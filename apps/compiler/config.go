package main

import (
	"cmp"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"time"
)

type config struct {
	addr  string
	token string
	slots int
	// Compiles that may wait for a slot before the service answers saturated.
	maxQueued int
	// How long a compile waits for a slot before the service answers unavailable.
	queueWait time.Duration
	workDir   string
	// Each slot's TeX runs as uidBase+slot. Zero runs TeX as the service user.
	uidBase int

	r2AccountID     string
	r2AccessKey     string
	r2SecretKey     string
	sourcesBucket   string
	artifactsBucket string
}

const minTokenLength = 16

func loadConfig(getenv func(string) string) (config, error) {
	host := getenv("HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	port := getenv("PORT")
	if port == "" {
		port = "8080"
	}
	c := config{addr: net.JoinHostPort(host, port), token: getenv("COMPILER_TOKEN"), workDir: getenv("COMPILE_DIR")}
	if len(c.token) < minTokenLength {
		return c, fmt.Errorf("COMPILER_TOKEN must have at least %d characters", minTokenLength)
	}
	// The app's buckets, which the compiler reads sources from.
	c.r2AccountID = getenv("R2_ACCOUNT_ID")
	c.r2AccessKey, c.r2SecretKey = getenv("R2_ACCESS_KEY_ID"), getenv("R2_SECRET_ACCESS_KEY")
	for name, value := range map[string]string{"R2_ACCOUNT_ID": c.r2AccountID, "R2_ACCESS_KEY_ID": c.r2AccessKey, "R2_SECRET_ACCESS_KEY": c.r2SecretKey} {
		if value == "" {
			return c, fmt.Errorf("set %s", name)
		}
	}
	c.sourcesBucket = cmp.Or(getenv("SOURCES_BUCKET"), "texfolia-sources")
	c.artifactsBucket = cmp.Or(getenv("ARTIFACTS_BUCKET"), "texfolia-compilations")
	if c.workDir == "" {
		c.workDir = filepath.Join(os.TempDir(), "texfolia-compiler")
	}
	var err error
	if c.slots, err = intSetting(getenv, "COMPILE_SLOTS", runtime.NumCPU(), 1, 64); err != nil {
		return c, err
	}
	if c.maxQueued, err = intSetting(getenv, "COMPILE_MAX_QUEUED", 100, 0, 10_000); err != nil {
		return c, err
	}
	waitMs, err := intSetting(getenv, "COMPILE_QUEUE_TIMEOUT_MS", 120_000, 1, 600_000)
	if err != nil {
		return c, err
	}
	c.queueWait = time.Duration(waitMs) * time.Millisecond
	switch sandbox := getenv("COMPILE_SANDBOX"); sandbox {
	case "uid":
		if os.Geteuid() != 0 {
			return c, errors.New("COMPILE_SANDBOX=uid needs the service to run as root")
		}
		if c.uidBase, err = intSetting(getenv, "COMPILE_UID_BASE", 20_000, 1_000, 1<<30); err != nil {
			return c, err
		}
	case "none", "":
	default:
		return c, fmt.Errorf("COMPILE_SANDBOX must be uid or none, not %q", sandbox)
	}
	return c, nil
}

func intSetting(getenv func(string) string, name string, fallback, minimum, maximum int) (int, error) {
	raw := getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < minimum || value > maximum {
		return 0, fmt.Errorf("%s must be between %d and %d, not %q", name, minimum, maximum, raw)
	}
	return value, nil
}
