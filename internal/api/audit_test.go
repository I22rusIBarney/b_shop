package api

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"bshop/internal/settings"
)

// A new changing admin endpoint must be named for the journal or skipped on purpose.
func TestEveryAdminChangeIsAudited(t *testing.T) {
	files, _ := filepath.Glob("*.go")
	re := regexp.MustCompile(`HandleFunc\("((?:POST|PUT|PATCH|DELETE) /api/admin/[^"]+)"`)
	seen := map[string]bool{}
	for _, f := range files {
		raw, _ := os.ReadFile(f)
		for _, m := range re.FindAllStringSubmatch(string(raw), -1) {
			seen[m[1]] = true
			_, named := auditRoutes[m[1]]
			if named == auditSkip[m[1]] {
				t.Errorf("%s: add it to auditRoutes or auditSkip (exactly one)", m[1])
			}
		}
	}
	if len(seen) < 40 {
		t.Fatalf("only %d routes found", len(seen))
	}
	for p := range auditRoutes {
		if strings.Contains(p, "/api/admin/") && !seen[p] {
			t.Errorf("%s is not a route", p)
		}
	}
}

func TestAuditDiffHidesSecrets(t *testing.T) {
	before := map[string]any{"secret_key": settings.Mask, "proxy_url": "", "shop_id": "1", "enabled": false}
	after := map[string]any{"secret_key": settings.Mask, "proxy_url": "socks5://bob:hunter2@host:1", "shop_id": "1", "enabled": true,
		"nested": map[string]any{"token": "abc123"}}
	sent := map[string]any{"secret_key": "live_verysecret"}
	got := auditDiff(before, after, sent)
	text := ""
	for _, c := range got {
		text += c.Key + "=" + c.From + ">" + c.To + ";"
	}
	for _, bad := range []string{"hunter2", "verysecret", "abc123", "shop_id"} {
		if strings.Contains(text, bad) {
			t.Fatalf("%q in %s", bad, text)
		}
	}
	for _, want := range []string{"enabled=нет>да", "secret_key=>изменено", "socks5://•••@host:1"} {
		if !strings.Contains(text, want) {
			t.Fatalf("no %q in %s", want, text)
		}
	}
	if n := auditDiff(before, before, map[string]any{"secret_key": settings.Mask}); len(n) != 0 {
		t.Fatalf("no change, but %v", n)
	}
}
