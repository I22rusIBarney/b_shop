package settings

import (
	"errors"
	"net/url"
	"strings"
)

// Guard: where to read the verdicts of the subscription guard (BobrNet) — who shares or resells a subscription.
type Guard struct {
	Enabled bool   `json:"enabled"`
	URL     string `json:"url"`
	Key     string `json:"key" secret:"true"`
}

func (g *Guard) Validate() error {
	// BobrNet gives one code: address#key. It may land in either field.
	for _, v := range []string{g.Key, g.URL} {
		if addr, key, ok := strings.Cut(strings.TrimSpace(v), "#"); ok && strings.HasPrefix(addr, "https://") && key != "" {
			g.URL, g.Key = addr, key
			break
		}
	}
	g.URL = strings.TrimRight(strings.TrimSpace(g.URL), "/")
	g.Key = strings.TrimSpace(g.Key)
	if g.URL == "" && g.Key == "" && !g.Enabled {
		return nil
	}
	u, err := url.Parse(g.URL)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return errors.New("адрес: нужен вида https://bnodes.ваш-домен")
	}
	if g.Enabled && g.Key == "" {
		return errors.New("вставьте код из BobrNet: «Страж» → группа → «Для магазина»")
	}
	return nil
}
