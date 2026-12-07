package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	maxCodeBytes   = 64 * 1024
	maxOutputBytes = 64 * 1024
)

// TestCase is one top-level Go test result.
type TestCase struct {
	Name   string `json:"name"`
	Passed bool   `json:"passed"`
}

// RunResult is returned to the browser after compiling/running code.
type RunResult struct {
	OK       bool       `json:"ok"`
	Phase    string     `json:"phase"` // compile | test | run
	Output   string     `json:"output"`
	Tests    []TestCase `json:"tests,omitempty"`
	TimedOut bool       `json:"timedOut"`
	Millis   int64      `json:"millis"`
}

// Runner compiles and runs user code in throw-away temp directories.
// Code runs locally with the current user's rights, with a timeout and an
// output cap. The server only listens on localhost.
type Runner struct {
	goBin   string
	workDir string
	sem     chan struct{}
}

func NewRunner(workDir string) (*Runner, error) {
	goBin, err := exec.LookPath("go")
	if err != nil {
		for _, p := range []string{`C:\Program Files\Go\bin\go.exe`, "/usr/local/go/bin/go", "/usr/bin/go"} {
			if _, e := os.Stat(p); e == nil {
				goBin, err = p, nil
				break
			}
		}
	}
	if err != nil {
		return nil, errors.New("Go toolchain not found in PATH")
	}
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		return nil, err
	}
	if abs, e := filepath.Abs(workDir); e == nil {
		workDir = abs
	}
	return &Runner{goBin: goBin, workDir: workDir, sem: make(chan struct{}, 3)}, nil
}

func (r *Runner) env() []string {
	return append(os.Environ(), "GOPROXY=off", "GOFLAGS=-mod=mod", "CGO_ENABLED=0", "GO111MODULE=on", "GOTOOLCHAIN=local")
}

type limitedBuffer struct {
	bytes.Buffer
	truncated bool
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	remaining := maxOutputBytes - l.Len()
	if remaining <= 0 {
		l.truncated = true
		return len(p), nil
	}
	if len(p) > remaining {
		l.Buffer.Write(p[:remaining])
		l.truncated = true
		return len(p), nil
	}
	return l.Buffer.Write(p)
}

func (l *limitedBuffer) String() string {
	s := l.Buffer.String()
	if l.truncated {
		s += "\n… (تم اقتطاع الإخراج)"
	}
	return s
}

func (r *Runner) newDir() (string, error) {
	dir, err := os.MkdirTemp(r.workDir, "run-*")
	if err != nil {
		return "", err
	}
	mod := "module exercise\n\ngo 1.22\n"
	return dir, os.WriteFile(filepath.Join(dir, "go.mod"), []byte(mod), 0o644)
}

func (r *Runner) acquire(ctx context.Context) error {
	select {
	case r.sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
func (r *Runner) release() { <-r.sem }

// exec runs a command, capturing combined output and enforcing the context.
func (r *Runner) exec(ctx context.Context, dir string, name string, args ...string) (string, error, bool) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	cmd.Env = r.env()
	var out limitedBuffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err := cmd.Run()
	text := out.String()
	if err != nil && strings.TrimSpace(text) == "" {
		var ee *exec.ExitError
		if !errors.As(err, &ee) {
			text = "تعذر تشغيل البرنامج: " + err.Error()
		}
	}
	return text, err, errors.Is(ctx.Err(), context.DeadlineExceeded)
}

var testLine = regexp.MustCompile(`^--- (PASS|FAIL): (\S+)`)

func ensureMainPkg(code string) string {
	for _, line := range strings.Split(code, "\n") {
		tr := strings.TrimSpace(line)
		if tr == "" || strings.HasPrefix(tr, "//") {
			continue
		}
		if strings.HasPrefix(tr, "package ") {
			return strings.Replace(code, line, strings.Replace(line, tr, "package main", 1), 1)
		}
		break
	}
	return "package main\n\n" + code
}

// RunTests compiles main + test file and runs the tests.
func (r *Runner) RunTests(ctx context.Context, code, testCode string) RunResult {
	return r.RunTestsFilter(ctx, code, testCode, "")
}

// RunTestsFilter runs tests, optionally filtered by a -test.run regexp.
func (r *Runner) RunTestsFilter(ctx context.Context, code, testCode, filter string) RunResult {
	start := time.Now()
	res := RunResult{Phase: "compile"}
	if len(code) > maxCodeBytes {
		res.Output = "الكود كبير جدًا"
		return res
	}
	if err := r.acquire(ctx); err != nil {
		res.Output = "الخادم مشغول، حاول مرة أخرى"
		return res
	}
	defer r.release()

	dir, err := r.newDir()
	if err != nil {
		res.Output = "تعذر إنشاء مجلد مؤقت: " + err.Error()
		return res
	}
	defer os.RemoveAll(dir)
	_ = os.WriteFile(filepath.Join(dir, "main.go"), []byte(ensureMainPkg(code)), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "main_test.go"), []byte(ensureMainPkg(testCode)), 0o644)

	cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	exe := "exercise.test.exe"
	out, err, timedOut := r.exec(cctx, dir, r.goBin, "test", "-c", "-o", exe, ".")
	if err != nil {
		res.Output = cleanOutput(out, dir)
		res.TimedOut = timedOut
		res.Millis = time.Since(start).Milliseconds()
		return res
	}

	res.Phase = "test"
	tctx, tcancel := context.WithTimeout(ctx, 15*time.Second)
	defer tcancel()
	args := []string{"-test.v", "-test.timeout", "8s"}
	if strings.TrimSpace(filter) != "" {
		args = append(args, "-test.run", strings.TrimSpace(filter))
	}
	out, err, timedOut = r.exec(tctx, dir, filepath.Join(dir, exe), args...)
	res.Output = cleanOutput(out, dir)
	res.TimedOut = timedOut || strings.Contains(out, "panic: test timed out")
	for _, line := range strings.Split(out, "\n") {
		if m := testLine.FindStringSubmatch(strings.TrimRight(line, "\r")); m != nil {
			res.Tests = append(res.Tests, TestCase{Name: m[2], Passed: m[1] == "PASS"})
		}
	}
	res.OK = err == nil && len(res.Tests) > 0
	res.Millis = time.Since(start).Milliseconds()
	return res
}

// RunMain builds and runs a standalone main program (playground).
func (r *Runner) RunMain(ctx context.Context, code string) RunResult {
	return r.RunFiles(ctx, map[string]string{"main.go": code})
}

// RunFiles builds and runs a multi-file Go package (used by the interactive terminal REPL).
func (r *Runner) RunFiles(ctx context.Context, files map[string]string) RunResult {
	start := time.Now()
	res := RunResult{Phase: "compile"}
	if len(files) == 0 || len(files) > 8 {
		res.Output = "عدد الملفات غير صالح"
		return res
	}
	total := 0
	for name, content := range files {
		if name == "" || filepath.Base(name) != name || !strings.HasSuffix(name, ".go") {
			res.Output = "اسم ملف غير صالح"
			return res
		}
		total += len(content)
	}
	if total > maxCodeBytes*2 {
		res.Output = "الكود كبير جدًا"
		return res
	}
	if err := r.acquire(ctx); err != nil {
		res.Output = "الخادم مشغول، حاول مرة أخرى"
		return res
	}
	defer r.release()

	dir, err := r.newDir()
	if err != nil {
		res.Output = "تعذر إنشاء مجلد مؤقت: " + err.Error()
		return res
	}
	defer os.RemoveAll(dir)
	for name, content := range files {
		_ = os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644)
	}

	cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	exe := "program.exe"
	out, err, timedOut := r.exec(cctx, dir, r.goBin, "build", "-o", exe, ".")
	if err != nil {
		res.Output = cleanOutput(out, dir)
		res.TimedOut = timedOut
		res.Millis = time.Since(start).Milliseconds()
		return res
	}
	res.Phase = "run"
	rctx, rcancel := context.WithTimeout(ctx, 8*time.Second)
	defer rcancel()
	out, err, timedOut = r.exec(rctx, dir, filepath.Join(dir, exe))
	res.Output = cleanOutput(out, dir)
	res.TimedOut = timedOut
	if timedOut {
		res.Output += "\n⏱ توقف البرنامج لأنه تجاوز 8 ثوانٍ."
	}
	res.OK = err == nil
	res.Millis = time.Since(start).Milliseconds()
	return res
}

func cleanOutput(out, dir string) string {
	out = strings.ReplaceAll(out, dir+string(filepath.Separator), "")
	out = strings.ReplaceAll(out, dir, "")
	out = strings.ReplaceAll(out, "\r\n", "\n")
	var keep []string
	for _, line := range strings.Split(out, "\n") {
		if strings.HasPrefix(line, "# exercise") { // go build banner
			continue
		}
		keep = append(keep, line)
	}
	out = strings.Join(keep, "\n")
	out = strings.ReplaceAll(out, `.\solution_test.go`, "main_test.go")
	out = strings.ReplaceAll(out, `.\main_test.go`, "main_test.go")
	out = strings.ReplaceAll(out, `.\solution.go`, "main.go")
	out = strings.ReplaceAll(out, `.\repl.go`, "repl.go")
	out = strings.ReplaceAll(out, `.\main.go`, "main.go")
	return strings.TrimSpace(out)
}
