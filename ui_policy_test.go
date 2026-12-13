package calendar

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Mirror Sol's kit checks before a Calendar revision reaches the bundle.
func TestCalendarUIStyles(t *testing.T) {
	colors := regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(`)
	inline := regexp.MustCompile(`(?i)\sstyle\s*=|<style[\s>]`)
	for _, ext := range []string{"css", "html", "js"} {
		files, err := filepath.Glob("ui/*." + ext)
		if err != nil || len(files) == 0 {
			t.Fatalf("ui/*.%s: %v, %v", ext, files, err)
		}
		policy := inline
		if ext == "css" {
			policy = colors
		}
		for _, path := range files {
			body, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			for i, line := range strings.Split(string(body), "\n") {
				if policy.MatchString(line) {
					t.Errorf("%s:%d: use a CSS class and theme tokens: %s", path, i+1, line)
				}
			}
		}
	}
}
