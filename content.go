package main

import (
	"bufio"
	"embed"
	"fmt"
	"path"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

//go:embed content/*.txt
var contentFS embed.FS

// Topic is one chapter of the Go curriculum.
type Topic struct {
	ID       string `json:"id"`
	Order    int    `json:"order"`
	Title    string `json:"title"`
	English  string `json:"english"`
	Summary  string `json:"summary"`
	Keywords string `json:"keywords"`
}

// Task is a coding exercise checked by real Go tests.
type Task struct {
	ID          string `json:"id"`
	Topic       string `json:"topic"`
	Order       int    `json:"order"`
	Title       string `json:"title"`
	Difficulty  int    `json:"difficulty"`
	Description string `json:"description"`
	Hint        string `json:"hint"`
	Starter     string `json:"starter"`
	Test        string `json:"-"`
	Solution    string `json:"-"`
}

// Curriculum holds all topics and tasks (loaded once at start-up).
type Curriculum struct {
	Topics    []Topic
	topicByID map[string]*Topic
	Tasks     []*Task
	taskByID  map[string]*Task
}

var topicList = []Topic{
	{"basics", 1, "الأساسيات", "Basics", "المتغيرات، الأنواع، الثوابت والتحويل بين الأنواع.", "var := const int float64 string bool"},
	{"control", 2, "الشروط والحلقات", "Control flow", "if و switch وحلقة for الوحيدة في Go.", "if else switch for range break continue"},
	{"functions", 3, "الدوال", "Functions", "قيم متعددة، variadic، و closures.", "func return variadic closure recursion"},
	{"slices", 4, "الـ Slices", "Slices", "المصفوفات المرنة: append و make و slicing.", "slice array append make len cap copy"},
	{"maps", 5, "الـ Maps", "Maps", "جداول المفتاح والقيمة والتعامل مع الغياب.", "map key value delete comma ok"},
	{"strings", 6, "النصوص", "Strings", "bytes و runes وحزم strings و unicode.", "string rune byte strings unicode utf8"},
	{"structs", 7, "الـ Structs والـ Methods", "Structs", "تعريف الأنواع وإضافة سلوك لها.", "struct method receiver embedding"},
	{"interfaces", 8, "الواجهات", "Interfaces", "تعدد الأشكال، Stringer، و type switch.", "interface polymorphism type switch assertion"},
	{"errors", 9, "معالجة الأخطاء", "Errors", "error كقيمة، wrapping، و errors.Is / errors.As.", "error errors.New fmt.Errorf %w Is As"},
	{"pointers", 10, "المؤشرات", "Pointers", "العناوين، المؤشرات، والقوائم المترابطة.", "pointer & * nil new linked list"},
	{"concurrency", 11, "التزامن", "Concurrency", "goroutines و channels و sync.WaitGroup.", "goroutine channel select sync WaitGroup Mutex"},
	{"generics", 12, "الـ Generics", "Generics", "كتابة دوال عامة تعمل مع أي نوع.", "generics type parameter constraint any comparable"},
}

// LoadCurriculum parses all embedded content files.
func LoadCurriculum() (*Curriculum, error) {
	c := &Curriculum{
		Topics:    append([]Topic(nil), topicList...),
		topicByID: map[string]*Topic{},
		taskByID:  map[string]*Task{},
	}
	for i := range c.Topics {
		c.topicByID[c.Topics[i].ID] = &c.Topics[i]
	}
	entries, err := contentFS.ReadDir("content")
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		name := e.Name()
		topicID := strings.TrimSuffix(name, path.Ext(name))
		if _, ok := c.topicByID[topicID]; !ok {
			return nil, fmt.Errorf("content/%s: unknown topic %q", name, topicID)
		}
		raw, err := contentFS.ReadFile("content/" + name)
		if err != nil {
			return nil, err
		}
		tasks, err := parseTasks(topicID, string(raw))
		if err != nil {
			return nil, fmt.Errorf("content/%s: %w", name, err)
		}
		for _, t := range tasks {
			if _, dup := c.taskByID[t.ID]; dup {
				return nil, fmt.Errorf("duplicate task id %q", t.ID)
			}
			c.Tasks = append(c.Tasks, t)
			c.taskByID[t.ID] = t
		}
	}
	order := map[string]int{}
	for _, t := range c.Topics {
		order[t.ID] = t.Order
	}
	sort.SliceStable(c.Tasks, func(i, j int) bool {
		a, b := c.Tasks[i], c.Tasks[j]
		if order[a.Topic] != order[b.Topic] {
			return order[a.Topic] < order[b.Topic]
		}
		return a.Order < b.Order
	})
	return c, nil
}

// parseTasks reads the simple "@@section" text format.
//
//	@@task <id> | <difficulty> | <title>
//	@@desc / @@hint / @@starter / @@test / @@solution
func parseTasks(topic, raw string) ([]*Task, error) {
	var tasks []*Task
	var cur *Task
	var section string
	buf := map[string]*strings.Builder{}

	flush := func() error {
		if cur == nil {
			return nil
		}
		cur.Description = strings.TrimSpace(buf["desc"].String())
		cur.Hint = strings.TrimSpace(buf["hint"].String())
		cur.Starter = strings.TrimSpace(buf["starter"].String()) + "\n"
		cur.Test = strings.TrimSpace(buf["test"].String()) + "\n"
		cur.Solution = strings.TrimSpace(buf["solution"].String()) + "\n"
		if cur.Description == "" || cur.Starter == "\n" || cur.Test == "\n" || cur.Solution == "\n" {
			return fmt.Errorf("task %s is missing a section", cur.ID)
		}
		tasks = append(tasks, cur)
		return nil
	}

	sc := bufio.NewScanner(strings.NewReader(raw))
	sc.Buffer(make([]byte, 1024*1024), 1024*1024)
	for sc.Scan() {
		line := strings.TrimRight(sc.Text(), "\r")
		if strings.HasPrefix(line, "@@task ") {
			if err := flush(); err != nil {
				return nil, err
			}
			parts := strings.SplitN(strings.TrimPrefix(line, "@@task "), "|", 3)
			if len(parts) != 3 {
				return nil, fmt.Errorf("bad task header: %q", line)
			}
			diff, err := strconv.Atoi(strings.TrimSpace(parts[1]))
			if err != nil || diff < 1 || diff > 3 {
				return nil, fmt.Errorf("bad difficulty in %q", line)
			}
			cur = &Task{
				ID:         strings.TrimSpace(parts[0]),
				Topic:      topic,
				Order:      len(tasks) + 1,
				Title:      strings.TrimSpace(parts[2]),
				Difficulty: diff,
			}
			buf = map[string]*strings.Builder{}
			for _, s := range []string{"desc", "hint", "starter", "test", "solution"} {
				buf[s] = &strings.Builder{}
			}
			section = ""
			continue
		}
		if strings.HasPrefix(line, "@@") && cur != nil {
			section = strings.TrimSpace(strings.TrimPrefix(line, "@@"))
			if _, ok := buf[section]; !ok {
				return nil, fmt.Errorf("task %s: unknown section %q", cur.ID, section)
			}
			continue
		}
		if cur != nil && section != "" {
			buf[section].WriteString(line)
			buf[section].WriteByte('\n')
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if err := flush(); err != nil {
		return nil, err
	}
	return tasks, nil
}

func (c *Curriculum) Topic(id string) (*Topic, bool) { t, ok := c.topicByID[id]; return t, ok }
func (c *Curriculum) Task(id string) (*Task, bool)   { t, ok := c.taskByID[id]; return t, ok }

var topicMatchWords = map[string][]string{
	"basics":      {"var", "const", "int", "uint", "float64", "float32", "bool", "strconv", "fmt", "متغير", "متغيرات", "ثابت", "ثوابت", "اساسيات", "أساسيات", "تحويل"},
	"control":     {"if", "else", "switch", "case", "for", "range", "break", "continue", "loop", "loops", "fizzbuzz", "شرط", "شروط", "حلقة", "حلقات", "تكرار", "لوب"},
	"functions":   {"func", "function", "functions", "return", "variadic", "closure", "closures", "recursion", "recursive", "defer", "دالة", "دوال", "كلوجر"},
	"slices":      {"slice", "slices", "array", "arrays", "append", "cap", "copy", "مصفوفة", "مصفوفات", "شريحة", "شرائح", "سلايس"},
	"maps":        {"map", "maps", "delete", "ماب", "خريطة", "خرائط", "مفتاح"},
	"strings":     {"string", "strings", "rune", "runes", "byte", "bytes", "utf8", "unicode", "builder", "نص", "نصوص", "حرف", "حروف", "سترينج"},
	"structs":     {"struct", "structs", "method", "methods", "receiver", "embedding", "ستركت", "هيكل", "هياكل", "ميثود"},
	"interfaces":  {"interface", "interfaces", "polymorphism", "stringer", "assertion", "واجهة", "واجهات", "انترفيس"},
	"errors":      {"error", "errors", "errorf", "panic", "recover", "unwrap", "خطأ", "أخطاء", "اخطاء", "ايرور"},
	"pointers":    {"pointer", "pointers", "nil", "address", "dereference", "مؤشر", "مؤشرات", "بوينتر", "عنوان"},
	"concurrency": {"goroutine", "goroutines", "channel", "channels", "chan", "select", "waitgroup", "mutex", "sync", "atomic", "concurrent", "concurrency", "تزامن", "توازي", "قناة", "قنوات", "جوروتين"},
	"generics":    {"generic", "generics", "comparable", "ordered", "constraint", "constraints", "جينيريك", "عامة"},
}

// DetectTopics extracts Go curriculum topics mentioned in free-form Arabic or English text,
// ordered by number of keyword hits (then curriculum order).
func (c *Curriculum) DetectTopics(text string) []string {
	low := strings.ToLower(text)
	hits := map[string]int{}
	if strings.Contains(low, ":=") {
		hits["basics"]++
	}
	if strings.Contains(low, "%w") {
		hits["errors"]++
	}
	if strings.Contains(low, "<-") {
		hits["concurrency"]++
	}
	tokens := strings.FieldsFunc(low, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != 'ـ'
	})
	seen := map[string]bool{}
	for _, tok := range tokens {
		tok = strings.ReplaceAll(tok, "ـ", "")
		candidates := []string{tok}
		trimmed := tok
		if strings.HasPrefix(trimmed, "و") && len([]rune(trimmed)) >= 4 {
			trimmed = strings.TrimPrefix(trimmed, "و")
			candidates = append(candidates, trimmed)
		}
		if strings.HasPrefix(trimmed, "ال") && len([]rune(trimmed)) >= 4 {
			candidates = append(candidates, strings.TrimPrefix(trimmed, "ال"))
		}
		for _, cand := range candidates {
			if seen[cand] {
				continue
			}
			for topicID, words := range topicMatchWords {
				for _, w := range words {
					if cand == w {
						hits[topicID]++
						seen[cand] = true
					}
				}
			}
		}
	}
	var matched []string
	for _, t := range c.Topics {
		if hits[t.ID] > 0 {
			matched = append(matched, t.ID)
		}
	}
	sort.SliceStable(matched, func(i, j int) bool {
		return hits[matched[i]] > hits[matched[j]]
	})
	return matched
}
