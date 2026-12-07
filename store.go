package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// Note is something the learner wrote about what they studied.
type Note struct {
	ID        string    `json:"id"`
	Topic     string    `json:"topic"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// Progress tracks one task for the learner.
type Progress struct {
	Solved         bool       `json:"solved"`
	Attempts       int        `json:"attempts"`
	Code           string     `json:"code,omitempty"`
	SolvedAt       *time.Time `json:"solvedAt,omitempty"`
	SolutionViewed bool       `json:"solutionViewed"`
}

// Data is the entire persisted state.
type Data struct {
	Notes    []Note               `json:"notes"`
	Learned  map[string]bool      `json:"learned"`
	Progress map[string]*Progress `json:"progress"`
	Activity map[string]int       `json:"activity"` // yyyy-mm-dd → tasks solved that day
}

// Store is a tiny JSON-file database guarded by a mutex.
type Store struct {
	mu   sync.Mutex
	path string
	d    Data
}

func OpenStore(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(dir, "store.json")}
	s.d = Data{Learned: map[string]bool{}, Progress: map[string]*Progress{}, Activity: map[string]int{}}
	b, err := os.ReadFile(s.path)
	if err == nil {
		if err := json.Unmarshal(b, &s.d); err != nil {
			return nil, errors.New("store.json is corrupted: " + err.Error())
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if s.d.Learned == nil {
		s.d.Learned = map[string]bool{}
	}
	if s.d.Progress == nil {
		s.d.Progress = map[string]*Progress{}
	}
	if s.d.Activity == nil {
		s.d.Activity = map[string]int{}
	}
	return s, nil
}

// saveLocked must be called with s.mu held. Writes atomically.
func (s *Store) saveLocked() error {
	b, err := json.MarshalIndent(&s.d, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// ---- notes ----

func (s *Store) Notes(topic string) []Note {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Note{}
	for _, n := range s.d.Notes {
		if topic == "" || n.Topic == topic {
			out = append(out, n)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out
}

func (s *Store) AddNote(n Note) (Note, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	n.ID, n.CreatedAt, n.UpdatedAt = newID(), now, now
	s.d.Notes = append(s.d.Notes, n)
	return n, s.saveLocked()
}

func (s *Store) UpdateNote(id string, upd Note) (Note, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.d.Notes {
		if s.d.Notes[i].ID == id {
			s.d.Notes[i].Topic, s.d.Notes[i].Title, s.d.Notes[i].Body = upd.Topic, upd.Title, upd.Body
			s.d.Notes[i].UpdatedAt = time.Now()
			return s.d.Notes[i], true, s.saveLocked()
		}
	}
	return Note{}, false, nil
}

func (s *Store) DeleteNote(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.d.Notes {
		if s.d.Notes[i].ID == id {
			s.d.Notes = append(s.d.Notes[:i], s.d.Notes[i+1:]...)
			return true, s.saveLocked()
		}
	}
	return false, nil
}

// ---- topics ----

func (s *Store) SetLearned(topic string, learned bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if learned {
		s.d.Learned[topic] = true
	} else {
		delete(s.d.Learned, topic)
	}
	return s.saveLocked()
}

func (s *Store) LearnedSet() map[string]bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]bool, len(s.d.Learned))
	for k, v := range s.d.Learned {
		out[k] = v
	}
	return out
}

// ---- progress ----

func (s *Store) ProgressFor(id string) Progress {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p := s.d.Progress[id]; p != nil {
		return *p
	}
	return Progress{}
}

func (s *Store) AllProgress() map[string]Progress {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]Progress, len(s.d.Progress))
	for k, v := range s.d.Progress {
		out[k] = *v
	}
	return out
}

func (s *Store) SaveCode(id, code string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.progLocked(id)
	p.Code = code
	return s.saveLocked()
}

// RecordAttempt stores the code and, on success, marks the task solved.
func (s *Store) RecordAttempt(id, code string, passed bool) (firstSolve bool, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.progLocked(id)
	p.Attempts++
	p.Code = code
	if passed && !p.Solved {
		now := time.Now()
		p.Solved, p.SolvedAt = true, &now
		s.d.Activity[now.Format("2006-01-02")]++
		firstSolve = true
	}
	return firstSolve, s.saveLocked()
}

func (s *Store) MarkSolutionViewed(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.progLocked(id).SolutionViewed = true
	return s.saveLocked()
}

func (s *Store) ResetTask(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.d.Progress, id)
	return s.saveLocked()
}

func (s *Store) progLocked(id string) *Progress {
	p := s.d.Progress[id]
	if p == nil {
		p = &Progress{}
		s.d.Progress[id] = p
	}
	return p
}

func (s *Store) ActivityCopy() map[string]int {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]int, len(s.d.Activity))
	for k, v := range s.d.Activity {
		out[k] = v
	}
	return out
}
