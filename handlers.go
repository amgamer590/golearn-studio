package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"sort"
	"strings"
	"time"
)

// Server wires the API together.
type Server struct {
	cur    *Curriculum
	store  *Store
	runner *Runner
}

type apiError struct {
	Error string `json:"error"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, apiError{msg})
}

func decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil && !errors.Is(err, io.EOF) {
		fail(w, http.StatusBadRequest, "JSON غير صالح")
		return false
	}
	return true
}

// Routes returns the HTTP handler (API + embedded frontend).
func (s *Server) Routes(static http.Handler) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"status": "ok", "time": time.Now().Format(time.RFC3339), "tasks": len(s.cur.Tasks), "topics": len(s.cur.Topics)})
	})
	mux.HandleFunc("GET /api/docs", s.handleDocs)

	mux.HandleFunc("GET /api/topics", s.handleTopics)
	mux.HandleFunc("PUT /api/topics/{id}/learned", s.handleSetLearned)

	mux.HandleFunc("GET /api/notes", s.handleNotesList)
	mux.HandleFunc("POST /api/notes", s.handleNoteCreate)
	mux.HandleFunc("PUT /api/notes/{id}", s.handleNoteUpdate)
	mux.HandleFunc("DELETE /api/notes/{id}", s.handleNoteDelete)

	mux.HandleFunc("GET /api/tasks", s.handleTasks)
	mux.HandleFunc("GET /api/tasks/{id}", s.handleTask)
	mux.HandleFunc("PUT /api/tasks/{id}/code", s.handleSaveCode)
	mux.HandleFunc("POST /api/tasks/{id}/run", s.handleRunTask)
	mux.HandleFunc("GET /api/tasks/{id}/solution", s.handleSolution)
	mux.HandleFunc("POST /api/tasks/{id}/reset", s.handleResetTask)

	mux.HandleFunc("GET /api/recommendations", s.handleRecommendations)
	mux.HandleFunc("GET /api/stats", s.handleStats)
	mux.HandleFunc("POST /api/playground/run", s.handlePlayground)
	mux.HandleFunc("POST /api/terminal/exec", s.handleTerminalExec)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		fail(w, http.StatusNotFound, "المسار غير موجود")
	})
	mux.Handle("/", static)

	return secure(logging(mux))
}

// ---------- middleware ----------

// secure protects the local code-runner: only localhost Host headers
// (blocks DNS-rebinding) and JSON writes only (blocks cross-site form posts).
func secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		switch strings.ToLower(host) {
		case "localhost", "127.0.0.1", "::1", "[::1]":
		default:
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") && r.Method != http.MethodGet && r.Method != http.MethodDelete {
			if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
				fail(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
				return
			}
		}
		if o := r.Header.Get("Origin"); o != "" && !strings.Contains(o, "://"+r.Host) {
			fail(w, http.StatusForbidden, "cross-origin request blocked")
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'self' https://play.golang.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (s *statusWriter) WriteHeader(c int) { s.code = c; s.ResponseWriter.WriteHeader(c) }

func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: 200}
		next.ServeHTTP(sw, r)
		if strings.HasPrefix(r.URL.Path, "/api/") {
			log.Printf("%s %s → %d (%s)", r.Method, r.URL.Path, sw.code, time.Since(start).Round(time.Millisecond))
		}
	})
}

// ---------- topics ----------

type topicView struct {
	Topic
	Learned     bool `json:"learned"`
	TotalTasks  int  `json:"totalTasks"`
	SolvedTasks int  `json:"solvedTasks"`
	Notes       int  `json:"notes"`
}

func (s *Server) handleTopics(w http.ResponseWriter, r *http.Request) {
	learned := s.store.LearnedSet()
	prog := s.store.AllProgress()
	notes := s.store.Notes("")
	noteCount := map[string]int{}
	for _, n := range notes {
		noteCount[n.Topic]++
	}
	out := make([]topicView, 0, len(s.cur.Topics))
	for _, t := range s.cur.Topics {
		v := topicView{Topic: t, Learned: learned[t.ID], Notes: noteCount[t.ID]}
		for _, task := range s.cur.Tasks {
			if task.Topic == t.ID {
				v.TotalTasks++
				if prog[task.ID].Solved {
					v.SolvedTasks++
				}
			}
		}
		out = append(out, v)
	}
	writeJSON(w, 200, out)
}

func (s *Server) handleSetLearned(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, ok := s.cur.Topic(id); !ok {
		fail(w, 404, "الموضوع غير موجود")
		return
	}
	var body struct {
		Learned bool `json:"learned"`
	}
	if !decode(w, r, &body) {
		return
	}
	if err := s.store.SetLearned(id, body.Learned); err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "learned": body.Learned})
}

// ---------- notes ----------

type noteInput struct {
	Topic string `json:"topic"`
	Title string `json:"title"`
	Body  string `json:"body"`
}

func (s *Server) validateNote(w http.ResponseWriter, in *noteInput) bool {
	in.Title, in.Body = strings.TrimSpace(in.Title), strings.TrimSpace(in.Body)
	if in.Title == "" && in.Body == "" {
		fail(w, 400, "اكتب عنوانًا أو نصًا")
		return false
	}
	if len(in.Title) > 200 || len(in.Body) > 20000 {
		fail(w, 400, "الملاحظة طويلة جدًا")
		return false
	}
	if in.Title == "" {
		in.Title = "ملاحظة"
	}
	if in.Topic != "" {
		if _, ok := s.cur.Topic(in.Topic); !ok {
			fail(w, 400, "موضوع غير معروف")
			return false
		}
	}
	return true
}

func (s *Server) handleNotesList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.store.Notes(r.URL.Query().Get("topic")))
}

func (s *Server) handleNoteCreate(w http.ResponseWriter, r *http.Request) {
	var in noteInput
	if !decode(w, r, &in) || !s.validateNote(w, &in) {
		return
	}
	detected := s.cur.DetectTopics(in.Title + " " + in.Body)
	if in.Topic == "" && len(detected) > 0 {
		in.Topic = detected[0]
	}
	n, err := s.store.AddNote(Note{Topic: in.Topic, Title: in.Title, Body: in.Body})
	if err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	// Mark selected + detected topics as learned so relevant exercises unlock immediately.
	unlocked := []string{}
	seen := map[string]bool{}
	if in.Topic != "" {
		_ = s.store.SetLearned(in.Topic, true)
		unlocked = append(unlocked, in.Topic)
		seen[in.Topic] = true
	}
	for _, tp := range detected {
		if !seen[tp] {
			_ = s.store.SetLearned(tp, true)
			unlocked = append(unlocked, tp)
			seen[tp] = true
		}
	}
	writeJSON(w, 201, struct {
		Note
		Detected []string `json:"detected,omitempty"`
	}{Note: n, Detected: unlocked})
}

func (s *Server) handleNoteUpdate(w http.ResponseWriter, r *http.Request) {
	var in noteInput
	if !decode(w, r, &in) || !s.validateNote(w, &in) {
		return
	}
	n, ok, err := s.store.UpdateNote(r.PathValue("id"), Note{Topic: in.Topic, Title: in.Title, Body: in.Body})
	if err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	if !ok {
		fail(w, 404, "الملاحظة غير موجودة")
		return
	}
	writeJSON(w, 200, n)
}

func (s *Server) handleNoteDelete(w http.ResponseWriter, r *http.Request) {
	ok, err := s.store.DeleteNote(r.PathValue("id"))
	if err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	if !ok {
		fail(w, 404, "الملاحظة غير موجودة")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- tasks ----------

type taskView struct {
	*Task
	Solved   bool `json:"solved"`
	Attempts int  `json:"attempts"`
	Learned  bool `json:"topicLearned"`
}

func (s *Server) view(t *Task, prog map[string]Progress, learned map[string]bool) taskView {
	p := prog[t.ID]
	return taskView{Task: t, Solved: p.Solved, Attempts: p.Attempts, Learned: learned[t.Topic]}
}

func (s *Server) handleTasks(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	topic, diff, status := q.Get("topic"), q.Get("difficulty"), q.Get("status")
	onlyLearned := q.Get("learned") == "true"
	prog, learned := s.store.AllProgress(), s.store.LearnedSet()
	out := []taskView{}
	for _, t := range s.cur.Tasks {
		if topic != "" && t.Topic != topic {
			continue
		}
		if diff != "" && diff != string(rune('0'+t.Difficulty)) {
			continue
		}
		if onlyLearned && !learned[t.Topic] {
			continue
		}
		solved := prog[t.ID].Solved
		if (status == "solved" && !solved) || (status == "todo" && solved) {
			continue
		}
		out = append(out, s.view(t, prog, learned))
	}
	writeJSON(w, 200, out)
}

func (s *Server) handleTask(w http.ResponseWriter, r *http.Request) {
	t, ok := s.cur.Task(r.PathValue("id"))
	if !ok {
		fail(w, 404, "التمرين غير موجود")
		return
	}
	p := s.store.ProgressFor(t.ID)
	code := p.Code
	if code == "" {
		code = t.Starter
	} else {
		code = strings.Replace(code, "package solution", "package main", 1)
	}
	writeJSON(w, 200, map[string]any{
		"task":           s.view(t, s.store.AllProgress(), s.store.LearnedSet()),
		"code":           code,
		"solutionViewed": p.SolutionViewed,
	})
}

func (s *Server) handleSaveCode(w http.ResponseWriter, r *http.Request) {
	t, ok := s.cur.Task(r.PathValue("id"))
	if !ok {
		fail(w, 404, "التمرين غير موجود")
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &body) {
		return
	}
	if len(body.Code) > maxCodeBytes {
		fail(w, 400, "الكود كبير جدًا")
		return
	}
	if err := s.store.SaveCode(t.ID, body.Code); err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleRunTask(w http.ResponseWriter, r *http.Request) {
	t, ok := s.cur.Task(r.PathValue("id"))
	if !ok {
		fail(w, 404, "التمرين غير موجود")
		return
	}
	var body struct {
		Code   string `json:"code"`
		Filter string `json:"filter"`
	}
	if !decode(w, r, &body) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	filter := strings.TrimSpace(body.Filter)
	res := s.runner.RunTestsFilter(ctx, body.Code, t.Test, filter)
	first := false
	if filter == "" {
		var err error
		first, err = s.store.RecordAttempt(t.ID, body.Code, res.OK)
		if err != nil {
			log.Println("store:", err)
		}
	} else {
		_ = s.store.SaveCode(t.ID, body.Code)
	}
	writeJSON(w, 200, map[string]any{"result": res, "firstSolve": first})
}

func (s *Server) handleSolution(w http.ResponseWriter, r *http.Request) {
	t, ok := s.cur.Task(r.PathValue("id"))
	if !ok {
		fail(w, 404, "التمرين غير موجود")
		return
	}
	_ = s.store.MarkSolutionViewed(t.ID)
	writeJSON(w, 200, map[string]string{"solution": t.Solution})
}

func (s *Server) handleResetTask(w http.ResponseWriter, r *http.Request) {
	t, ok := s.cur.Task(r.PathValue("id"))
	if !ok {
		fail(w, 404, "التمرين غير موجود")
		return
	}
	if err := s.store.ResetTask(t.ID); err != nil {
		fail(w, 500, "تعذر الحفظ")
		return
	}
	writeJSON(w, 200, map[string]string{"code": t.Starter})
}

func (s *Server) handlePlayground(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code string `json:"code"`
	}
	if !decode(w, r, &body) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	writeJSON(w, 200, s.runner.RunMain(ctx, body.Code))
}

func (s *Server) handleTerminalExec(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Files map[string]string `json:"files"`
	}
	if !decode(w, r, &body) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	writeJSON(w, 200, s.runner.RunFiles(ctx, body.Files))
}

// ---------- recommendations & stats ----------

// handleRecommendations suggests unsolved tasks from topics the learner
// marked as learned (easiest first); falls back to the first topic.
func (s *Server) handleRecommendations(w http.ResponseWriter, r *http.Request) {
	prog, learned := s.store.AllProgress(), s.store.LearnedSet()
	var picks []*Task
	for _, t := range s.cur.Tasks {
		if learned[t.Topic] && !prog[t.ID].Solved {
			picks = append(picks, t)
		}
	}
	reason := "تمارين من المواضيع التي تعلمتها"
	if len(learned) == 0 {
		reason = "ابدأ من الأساسيات — علّم المواضيع التي درستها لتظهر لك تمارين مناسبة"
		for _, t := range s.cur.Tasks {
			if t.Topic == s.cur.Topics[0].ID && !prog[t.ID].Solved {
				picks = append(picks, t)
			}
		}
	} else if len(picks) == 0 {
		reason = "أنهيت كل تمارين ما تعلمته 🎉 — ابدأ موضوعًا جديدًا"
	}
	// Prioritize the most recently studied topic so fresh exercises show up first.
	recentTopic := ""
	if notes := s.store.Notes(""); len(notes) > 0 {
		recentTopic = notes[0].Topic
	}
	sort.SliceStable(picks, func(i, j int) bool {
		ai, aj := picks[i].Topic == recentTopic, picks[j].Topic == recentTopic
		if ai != aj {
			return ai
		}
		return picks[i].Difficulty < picks[j].Difficulty
	})
	if len(picks) > 6 {
		picks = picks[:6]
	}
	out := make([]taskView, 0, len(picks))
	for _, t := range picks {
		out = append(out, s.view(t, prog, learned))
	}
	writeJSON(w, 200, map[string]any{"reason": reason, "tasks": out})
}

func (s *Server) handleStats(w http.ResponseWriter, r *http.Request) {
	prog, learned, act := s.store.AllProgress(), s.store.LearnedSet(), s.store.ActivityCopy()
	solved, attempts := 0, 0
	for _, p := range prog {
		attempts += p.Attempts
		if p.Solved {
			solved++
		}
	}
	// streak: consecutive days (ending today or yesterday) with ≥1 solve
	streak := 0
	day := time.Now()
	if act[day.Format("2006-01-02")] == 0 {
		day = day.AddDate(0, 0, -1)
	}
	for act[day.Format("2006-01-02")] > 0 {
		streak++
		day = day.AddDate(0, 0, -1)
	}
	last14 := make([]map[string]any, 0, 14)
	for i := 13; i >= 0; i-- {
		d := time.Now().AddDate(0, 0, -i).Format("2006-01-02")
		last14 = append(last14, map[string]any{"date": d, "solved": act[d]})
	}
	writeJSON(w, 200, map[string]any{
		"totalTasks":    len(s.cur.Tasks),
		"solvedTasks":   solved,
		"attempts":      attempts,
		"topicsLearned": len(learned),
		"totalTopics":   len(s.cur.Topics),
		"notes":         len(s.store.Notes("")),
		"streak":        streak,
		"activity":      last14,
	})
}

// ---------- docs ----------

func (s *Server) handleDocs(w http.ResponseWriter, r *http.Request) {
	type ep struct {
		Method string `json:"method"`
		Path   string `json:"path"`
		Desc   string `json:"description"`
	}
	writeJSON(w, 200, map[string]any{
		"name":    "GoLearn Studio API",
		"version": "1.0",
		"endpoints": []ep{
			{"GET", "/api/health", "حالة الخادم"},
			{"GET", "/api/topics", "المواضيع مع التقدم"},
			{"PUT", "/api/topics/{id}/learned", "تعليم موضوع كمتعلَّم {learned:bool}"},
			{"GET", "/api/notes?topic=", "قائمة الملاحظات"},
			{"POST", "/api/notes", "إضافة ملاحظة {topic,title,body}"},
			{"PUT", "/api/notes/{id}", "تعديل ملاحظة"},
			{"DELETE", "/api/notes/{id}", "حذف ملاحظة"},
			{"GET", "/api/tasks?topic=&difficulty=&status=&learned=", "قائمة التمارين"},
			{"GET", "/api/tasks/{id}", "تفاصيل تمرين مع الكود المحفوظ"},
			{"PUT", "/api/tasks/{id}/code", "حفظ الكود {code}"},
			{"POST", "/api/tasks/{id}/run", "تشغيل الاختبارات على الكود {code}"},
			{"GET", "/api/tasks/{id}/solution", "عرض الحل"},
			{"POST", "/api/tasks/{id}/reset", "إعادة التمرين"},
			{"GET", "/api/recommendations", "تمارين مقترحة"},
			{"GET", "/api/stats", "الإحصائيات"},
			{"POST", "/api/playground/run", "تشغيل برنامج Go {code}"},
		},
	})
}
