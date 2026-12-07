package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed web
var webFS embed.FS

func main() {
	addr := flag.String("addr", "127.0.0.1:8080", "listen address (keep it on localhost: the app runs code)")
	dataDir := flag.String("data", "data", "folder for saved progress")
	open := flag.Bool("open", true, "open the browser on start")
	exportDir := flag.String("export", "", "export a static GitHub Pages bundle to this folder and exit")
	flag.Parse()

	cur, err := LoadCurriculum()
	if err != nil {
		log.Fatalf("content: %v", err)
	}
	if *exportDir != "" {
		if err := ExportStaticSite(cur, *exportDir); err != nil {
			log.Fatalf("export: %v", err)
		}
		log.Printf("exported static site (%d topics, %d tasks) → %s", len(cur.Topics), len(cur.Tasks), *exportDir)
		return
	}
	store, err := OpenStore(*dataDir)
	if err != nil {
		log.Fatalf("store: %v", err)
	}
	runner, err := NewRunner(filepath.Join(*dataDir, "work"))
	if err != nil {
		log.Fatalf("runner: %v", err)
	}
	cleanWork(filepath.Join(*dataDir, "work"))

	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}
	static := noCache(http.FileServer(http.FS(sub)))
	srv := &Server{cur: cur, store: store, runner: runner}

	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatalf("cannot listen on %s: %v (is another copy running?)", *addr, err)
	}
	httpSrv := &http.Server{
		Handler:           srv.Routes(static),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      3 * time.Minute,
		IdleTimeout:       60 * time.Second,
	}

	url := "http://" + ln.Addr().String()
	log.Printf("GoLearn Studio → %s  (%d topics, %d tasks)", url, len(cur.Topics), len(cur.Tasks))
	if *open {
		go openBrowser(url)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	go func() {
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(ctx)
	}()
	if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	log.Println("bye 👋")
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		h.ServeHTTP(w, r)
	})
}

// cleanWork removes leftovers of crashed runs.
func cleanWork(dir string) {
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		_ = os.RemoveAll(filepath.Join(dir, e.Name()))
	}
}

func openBrowser(url string) {
	time.Sleep(300 * time.Millisecond)
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}
