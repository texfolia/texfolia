package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"
)

const (
	// The caller streams sources and the cache archive from its own storage.
	receiveTimeout    = 60 * time.Second
	maxCompileTimeout = 300 * time.Second
	previewTimeout    = 15 * time.Second
	responseTimeout   = 150 * time.Second
)

// The programs a compile may run. latexmk starts the engines, BibTeX, biber and
// makeindex itself.
var requiredPrograms = []string{"latexmk", "pdflatex", "xelatex", "lualatex", "biber", "bibtex"}

func main() {
	if len(os.Args) > 1 && os.Args[1] == limitedSubcommand {
		log.Print(execLimited(os.Args[2:]))
		os.Exit(limiterFailed)
	}
	if len(os.Args) == 2 && os.Args[1] == "healthcheck" {
		port := os.Getenv("PORT")
		if port == "" {
			port = "8080"
		}
		client := http.Client{Timeout: 4 * time.Second}
		response, err := client.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/health")
		if err != nil {
			os.Exit(1)
		}
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	settings, err := loadConfig(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	for _, program := range requiredPrograms {
		if _, err := exec.LookPath(program); err != nil {
			log.Fatalf("%s is not installed: %v", program, err)
		}
	}
	buckets, err := newBuckets(settings.r2AccountID, settings.r2AccessKey, settings.r2SecretKey, settings.sourcesBucket, settings.artifactsBucket)
	if err != nil {
		log.Fatal(err)
	}
	if err := createLocalBuckets(context.Background(), settings.r2AccountID, buckets); err != nil {
		log.Fatal(err)
	}
	service, err := newService(settings, storage{sources: buckets[0], artifacts: buckets[1]})
	if err != nil {
		log.Fatalf("Preparing %s failed: %v", settings.workDir, err)
	}
	server := &http.Server{
		Addr:              settings.addr,
		Handler:           service,
		ReadHeaderTimeout: 5 * time.Second,
		// A compile replaces both of these with the limits of its own phases.
		ReadTimeout:    receiveTimeout,
		WriteTimeout:   30 * time.Second,
		IdleTimeout:    120 * time.Second,
		MaxHeaderBytes: 16 * 1024,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	shutdownDone := make(chan struct{})
	go func() {
		defer close(shutdownDone)
		<-ctx.Done()
		limit := settings.queueWait + receiveTimeout + maxCompileTimeout + previewTimeout + responseTimeout
		shutdown, cancel := context.WithTimeout(context.Background(), limit)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			log.Printf("Shutdown failed: %v", err)
		}
	}()
	sandbox := "TeX runs as the service user"
	if settings.uidBase > 0 {
		sandbox = "TeX runs as one account per slot"
	}
	log.Printf("Compiler listening on %s with %d slots; %s", server.Addr, settings.slots, sandbox)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	if ctx.Err() != nil {
		<-shutdownDone
	}
	if err := service.Close(); err != nil {
		log.Printf("Wiping slots failed: %v", err)
	}
}
