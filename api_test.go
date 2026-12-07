package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func newTestServer(t *testing.T) http.Handler {
	t.Helper()
	// relative data dir, like a real run
	old, _ := os.Getwd()
	if err := os.Chdir(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chdir(old) })
	cur, err := LoadCurriculum()
	if err != nil {
		t.Fatal(err)
	}
	store, err := OpenStore("data")
	if err != nil {
		t.Fatal(err)
	}
	runner, err := NewRunner("data/work")
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{cur: cur, store: store, runner: runner}
	return s.Routes(http.NotFoundHandler())
}

func call(t *testing.T, h http.Handler, method, path string, body any) (int, map[string]any) {
	t.Helper()
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1:8080"+path, rd)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestAPIFlow(t *testing.T) {
	h := newTestServer(t)

	if code, _ := call(t, h, "GET", "/api/health", nil); code != 200 {
		t.Fatalf("health %d", code)
	}

	// a note marks the topic as learned and unlocks recommendations
	code, note := call(t, h, "POST", "/api/notes", map[string]string{"topic": "slices", "title": "t", "body": "b"})
	if code != 201 || note["id"] == "" {
		t.Fatalf("create note: %d %v", code, note)
	}
	if code, _ = call(t, h, "POST", "/api/notes", map[string]string{"topic": "nope", "title": "x"}); code != 400 {
		t.Errorf("unknown topic should be 400, got %d", code)
	}
	if code, _ = call(t, h, "POST", "/api/notes", map[string]string{}); code != 400 {
		t.Errorf("empty note should be 400, got %d", code)
	}
	_, rec := call(t, h, "GET", "/api/recommendations", nil)
	tasks, _ := rec["tasks"].([]any)
	if len(tasks) == 0 || tasks[0].(map[string]any)["topic"] != "slices" {
		t.Fatalf("recommendations should come from slices: %v", rec)
	}

	// wrong code fails, reference solution passes and counts once
	task, _ := LoadCurriculum()
	sw, _ := task.Task("slices-reverse")
	_, res := call(t, h, "POST", "/api/tasks/slices-reverse/run", map[string]string{"code": sw.Starter})
	if res["result"].(map[string]any)["ok"] != false {
		t.Fatal("starter must not pass")
	}
	_, res = call(t, h, "POST", "/api/tasks/slices-reverse/run", map[string]string{"code": sw.Solution})
	if res["result"].(map[string]any)["ok"] != true || res["firstSolve"] != true {
		t.Fatalf("solution should pass on first solve: %v", res)
	}
	_, res = call(t, h, "POST", "/api/tasks/slices-reverse/run", map[string]string{"code": sw.Solution})
	if res["firstSolve"] != false {
		t.Error("second solve must not count again")
	}
	_, stats := call(t, h, "GET", "/api/stats", nil)
	if stats["solvedTasks"].(float64) != 1 || stats["streak"].(float64) != 1 || stats["notes"].(float64) != 1 {
		t.Errorf("stats: %v", stats)
	}

	// free-text note without a dropdown topic auto-detects topics and prioritizes them
	code, autoNote := call(t, h, "POST", "/api/notes", map[string]string{
		"body": "اليوم اتعلمت المؤشرات و goroutines و channels",
	})
	if code != 201 || autoNote["topic"] != "concurrency" {
		t.Fatalf("auto topic detection failed: %d %v", code, autoNote)
	}
	_, rec2 := call(t, h, "GET", "/api/recommendations", nil)
	tasks2, _ := rec2["tasks"].([]any)
	if len(tasks2) == 0 || tasks2[0].(map[string]any)["topic"] != "concurrency" {
		t.Fatalf("recent auto-detected topic should be prioritized: %v", rec2)
	}

	// unknown ids, bad content type, foreign host
	if code, _ = call(t, h, "GET", "/api/tasks/nope", nil); code != 404 {
		t.Errorf("unknown task: %d", code)
	}
	req := httptest.NewRequest("GET", "http://evil.example/api/health", nil)
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != 403 {
		t.Errorf("foreign host should be 403, got %d", rr.Code)
	}
	req = httptest.NewRequest("POST", "http://127.0.0.1:8080/api/playground/run", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "text/plain")
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != 415 {
		t.Errorf("text/plain should be 415, got %d", rr.Code)
	}
}

func TestStorePersistence(t *testing.T) {
	dir := t.TempDir()
	s, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddNote(Note{Title: "keep me"}); err != nil {
		t.Fatal(err)
	}
	_ = s.SetLearned("basics", true)
	s2, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if n := s2.Notes(""); len(n) != 1 || n[0].Title != "keep me" || !s2.LearnedSet()["basics"] {
		t.Fatalf("data not persisted: %+v", n)
	}
}

func TestTerminalAndStaticExport(t *testing.T) {
	h := newTestServer(t)

	// Multi-file terminal REPL execution with an exercise function in scope
	code, res := call(t, h, "POST", "/api/terminal/exec", map[string]any{
		"files": map[string]string{
			"main.go": "package main\nfunc CelsiusToFahrenheit(c float64) float64 { return c*9/5 + 32 }\n",
			"repl.go": "package main\nimport \"fmt\"\nfunc main() { fmt.Println(CelsiusToFahrenheit(100)) }\n",
		},
	})
	if code != 200 || res["ok"] != true || res["output"] != "212" {
		t.Fatalf("terminal exec failed: %d %+v", code, res)
	}

	// User writing package main + their own func main() inside an exercise must pass cleanly
	code, mres := call(t, h, "POST", "/api/tasks/basics-celsius/run", map[string]string{
		"code": "package main\nimport \"fmt\"\nfunc CelsiusToFahrenheit(c float64) float64 { return c*9/5 + 32 }\nfunc main() { fmt.Println(CelsiusToFahrenheit(37)) }\n",
	})
	if code != 200 || mres["result"].(map[string]any)["ok"] != true {
		t.Fatalf("package main + func main() should pass exercise tests: %d %+v", code, mres)
	}

	// Filtered go test -run runs matching test without marking entire task solved
	cur, _ := LoadCurriculum()
	fb, _ := cur.Task("control-fizzbuzz")
	code, tres := call(t, h, "POST", "/api/tasks/control-fizzbuzz/run", map[string]string{
		"code":   fb.Solution,
		"filter": "TestFizzBuzzEdge",
	})
	if code != 200 || tres["result"].(map[string]any)["ok"] != true || tres["firstSolve"] != false {
		t.Fatalf("filtered test run unexpected: %d %+v", code, tres)
	}

	// Static GitHub Pages export
	outDir := t.TempDir()
	if err := ExportStaticSite(cur, outDir); err != nil {
		t.Fatalf("export static site: %v", err)
	}
	for _, f := range []string{"index.html", "style.css", "app.js", "curriculum.json", ".nojekyll"} {
		if _, err := os.Stat(outDir + string(os.PathSeparator) + f); err != nil {
			t.Errorf("missing exported file %s: %v", f, err)
		}
	}
}
