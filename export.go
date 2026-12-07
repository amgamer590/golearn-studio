package main

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
)

type staticTask struct {
	ID          string `json:"id"`
	Topic       string `json:"topic"`
	Order       int    `json:"order"`
	Title       string `json:"title"`
	Difficulty  int    `json:"difficulty"`
	Description string `json:"description"`
	Hint        string `json:"hint"`
	Starter     string `json:"starter"`
	Test        string `json:"test"`
	Solution    string `json:"solution"`
}

type staticBundle struct {
	Topics     []Topic             `json:"topics"`
	Tasks      []staticTask        `json:"tasks"`
	MatchWords map[string][]string `json:"matchWords"`
}

// ExportStaticSite writes a complete, self-contained GitHub Pages site to outDir.
func ExportStaticSite(cur *Curriculum, outDir string) error {
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return err
	}
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		return err
	}
	entries, err := fs.ReadDir(sub, ".")
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		b, err := fs.ReadFile(sub, e.Name())
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outDir, e.Name()), b, 0o644); err != nil {
			return err
		}
	}
	tasks := make([]staticTask, 0, len(cur.Tasks))
	for _, t := range cur.Tasks {
		tasks = append(tasks, staticTask{
			ID:          t.ID,
			Topic:       t.Topic,
			Order:       t.Order,
			Title:       t.Title,
			Difficulty:  t.Difficulty,
			Description: t.Description,
			Hint:        t.Hint,
			Starter:     t.Starter,
			Test:        t.Test,
			Solution:    t.Solution,
		})
	}
	bundle := staticBundle{
		Topics:     cur.Topics,
		Tasks:      tasks,
		MatchWords: topicMatchWords,
	}
	raw, err := json.MarshalIndent(bundle, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(outDir, "curriculum.json"), raw, 0o644); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(outDir, ".nojekyll"), []byte{}, 0o644)
}
