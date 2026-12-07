package main

import (
	"context"
	"testing"
	"time"
)

// TestAllTasks proves that every exercise is well-formed:
// the reference solution passes all tests, and the starter code compiles
// but does NOT pass (so a learner can't "solve" it by doing nothing).
func TestAllTasks(t *testing.T) {
	cur, err := LoadCurriculum()
	if err != nil {
		t.Fatal(err)
	}
	if len(cur.Tasks) < 30 {
		t.Fatalf("expected at least 30 tasks, got %d", len(cur.Tasks))
	}
	runner, err := NewRunner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, task := range cur.Tasks {
		task := task
		t.Run(task.ID, func(t *testing.T) {
			t.Parallel()
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()

			sol := runner.RunTests(ctx, task.Solution, task.Test)
			if !sol.OK {
				t.Fatalf("reference solution FAILED (%s):\n%s", sol.Phase, sol.Output)
			}
			if len(sol.Tests) == 0 {
				t.Fatal("no tests detected")
			}

			st := runner.RunTests(ctx, task.Starter, task.Test)
			if st.Phase == "compile" {
				t.Fatalf("starter does not compile:\n%s", st.Output)
			}
			if st.OK {
				t.Fatal("starter code already passes all tests")
			}
		})
	}
}

func TestEveryTopicHasTasks(t *testing.T) {
	cur, err := LoadCurriculum()
	if err != nil {
		t.Fatal(err)
	}
	count := map[string]int{}
	for _, task := range cur.Tasks {
		count[task.Topic]++
	}
	for _, tp := range cur.Topics {
		if count[tp.ID] < 3 {
			t.Errorf("topic %s has %d tasks", tp.ID, count[tp.ID])
		}
	}
}

func TestPlayground(t *testing.T) {
	runner, err := NewRunner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	ok := runner.RunMain(ctx, "package main\nimport \"fmt\"\nfunc main(){ fmt.Println(\"hi\") }\n")
	if !ok.OK || ok.Output != "hi" {
		t.Fatalf("unexpected: %+v", ok)
	}
	bad := runner.RunMain(ctx, "package main\nfunc main(){ x := 1 }\n")
	if bad.OK || bad.Phase != "compile" {
		t.Fatalf("expected compile error: %+v", bad)
	}
	loop := runner.RunMain(ctx, "package main\nfunc main(){ for {} }\n")
	if loop.OK || !loop.TimedOut {
		t.Fatalf("expected timeout: %+v", loop)
	}
}
