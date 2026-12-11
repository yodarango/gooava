// Package logging provides the application's error log and daily retention.
package logging

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

const fileLayout = "01.02.06_15.04.05"

type dailyWriter struct {
	mu  sync.Mutex
	dir string
}

// Init directs the standard error logger to logs in the application working directory.
// The caller can continue with stderr if the directory cannot be created.
func Init(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("create log directory: %w", err)
	}
	log.SetFlags(log.LstdFlags | log.Lmicroseconds | log.Lshortfile)
	log.SetOutput(&dailyWriter{dir: dir})
	return nil
}

func (w *dailyWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	// Keep errors visible in container logs, including when the filesystem fails.
	_, _ = os.Stderr.Write(p)
	if err := w.write(p, time.Now()); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "error writing application log: %v\n", err)
		return 0, err
	}
	return len(p), nil
}

func (w *dailyWriter) write(p []byte, now time.Time) error {
	if err := os.MkdirAll(w.dir, 0700); err != nil {
		return err
	}
	entries, err := os.ReadDir(w.dir)
	if err != nil {
		return err
	}
	day := now.Format("01.02.06")
	var current []string
	for _, entry := range entries {
		if !entry.Type().IsRegular() {
			continue
		}
		date, err := time.ParseInLocation(fileLayout, entry.Name(), now.Location())
		if err == nil && date.Format("01.02.06") == day {
			current = append(current, entry.Name())
		}
	}
	sort.Strings(current)
	name := now.Format(fileLayout)
	if len(current) > 0 {
		name = current[0]
	}
	file, err := os.OpenFile(filepath.Join(w.dir, name), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	if _, err := file.Write(p); err != nil {
		return err
	}

	// Keep today and the preceding 29 calendar days. Only remove our own files.
	cutoff := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, -29)
	for _, entry := range entries {
		if !entry.Type().IsRegular() || entry.Name() == name {
			continue
		}
		date, err := time.ParseInLocation(fileLayout, entry.Name(), now.Location())
		if err != nil || !date.Before(cutoff) {
			continue
		}
		// Record the intent before deleting so a failed write never silently deletes a log.
		if _, err := fmt.Fprintf(file, "%s retention: deleting expired log %s\n", now.Format(time.RFC3339), entry.Name()); err != nil {
			return err
		}
		if err := os.Remove(filepath.Join(w.dir, entry.Name())); err != nil {
			if _, writeErr := fmt.Fprintf(file, "%s ERROR retention: could not delete %s: %v\n", now.Format(time.RFC3339), entry.Name(), err); writeErr != nil {
				return writeErr
			}
			_, _ = fmt.Fprintf(os.Stderr, "retention: could not delete %s: %v\n", entry.Name(), err)
		}
	}
	return nil
}
