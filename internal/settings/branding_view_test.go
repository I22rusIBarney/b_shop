package settings

import "testing"

// The new cabinet look is opt-in: unknown or missing values keep the old one.
func TestBrandingView(t *testing.T) {
	for in, want := range map[string]string{"": "classic", "x": "classic", "classic": "classic", "lake": "lake"} {
		b := Defaults().Branding
		b.View = in
		if err := b.Validate(); err != nil {
			t.Fatal(err)
		}
		if b.View != want {
			t.Errorf("view %q: got %q, want %q", in, b.View, want)
		}
	}
}
