package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"bshop/internal/store"
)

// jsonInt reads a number the way Python writes it: 5, 1798.52 or null.
type jsonInt int64

func (n *jsonInt) UnmarshalJSON(b []byte) error {
	var f *float64
	if err := json.Unmarshal(b, &f); err != nil {
		return err
	}
	if f != nil {
		*n = jsonInt(*f)
	}
	return nil
}

// GuardFinding is one suspicious subscription as the guard in BobrNet sees it.
type GuardFinding struct {
	Key     string   `json:"key"`
	Name    string   `json:"name"`
	Score   jsonInt  `json:"score"`
	Level   string   `json:"level"` // warn | crit
	Devices jsonInt  `json:"devices"`
	IPs     jsonInt  `json:"ips"`
	Limit   *jsonInt `json:"limit"`
	Reasons []string `json:"reasons"`
	AI      string   `json:"ai"`
	OK      bool     `json:"ok"` // "all right" by the owner or by the AI
	Limited bool     `json:"limited"`

	SubscriptionID int64  `json:"subscription_id,omitempty"`
	CustomerID     int64  `json:"customer_id,omitempty"`
	CustomerName   string `json:"customer_name,omitempty"`
}

// GuardReport is the last check of the group.
type GuardReport struct {
	Enabled bool           `json:"enabled"` // connected in the settings
	On      bool           `json:"on"`      // the guard itself is switched on in BobrNet
	Group   string         `json:"group"`
	At      jsonInt        `json:"at"`
	Users   jsonInt        `json:"users"`
	Error   string         `json:"error,omitempty"`
	Found   []GuardFinding `json:"found"`
}

type guardCache struct {
	mu  sync.Mutex
	key string
	at  time.Time
	rep *GuardReport
	err error
}

// The key goes only to the configured host: a redirect would carry it elsewhere.
var guardHTTP = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (s *Service) fetchGuard(ctx context.Context, base, key string) (*GuardReport, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/ext/guard", nil)
	if err != nil {
		return nil, userErr("неверный адрес BobrNet")
	}
	req.Header.Set("Authorization", "Bearer "+key)
	client := guardHTTP
	if s.GuardClient != nil {
		client = s.GuardClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, userErr("BobrNet не отвечает — проверьте адрес")
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, userErr("BobrNet не отвечает — попробуйте позже")
	}
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return nil, userErr("ключ не подошёл: создайте новый код в BobrNet, «Страж» → группа → «Для магазина»")
	case resp.StatusCode == http.StatusNotFound:
		return nil, userErr("по этому адресу нет Стража: проверьте адрес и обновите BobrNet до 3.8.3")
	case resp.StatusCode != http.StatusOK:
		return nil, userErr(fmt.Sprintf("BobrNet ответил ошибкой %d", resp.StatusCode))
	}
	rep := &GuardReport{}
	if err := json.Unmarshal(raw, rep); err != nil {
		if json.Valid(raw) {
			s.Log.Error("guard: unexpected answer", "err", err)
			return nil, userErr("BobrNet ответил непонятно: обновите магазин и BobrNet")
		}
		return nil, userErr("по этому адресу отвечает не BobrNet")
	}
	return rep, nil
}

// Guard returns the guard's last verdicts matched to our customers. BobrNet is asked at most once a minute.
func (s *Service) Guard(ctx context.Context) (*GuardReport, error) {
	g := s.set().Guard
	if !g.Enabled {
		return &GuardReport{Found: []GuardFinding{}}, nil
	}
	c := &s.guard
	c.mu.Lock()
	defer c.mu.Unlock()
	if id := g.URL + "|" + g.Key; c.key != id || time.Since(c.at) > time.Minute {
		c.rep, c.err = s.fetchGuard(ctx, g.URL, g.Key)
		c.key, c.at = id, time.Now()
	}
	if c.err != nil {
		return nil, c.err
	}
	rep := *c.rep
	rep.Enabled = true
	rep.Found = append([]GuardFinding{}, c.rep.Found...)
	keys, names := []string{}, []string{}
	for _, f := range rep.Found {
		keys, names = append(keys, f.Key), append(names, f.Name)
	}
	owners, err := store.SubscriptionOwners(ctx, s.Store.Pool, keys, names)
	if err != nil {
		return nil, err
	}
	for i := range rep.Found {
		f := &rep.Found[i]
		for _, o := range owners {
			if o.Matches(f.Key, f.Name) {
				f.SubscriptionID, f.CustomerID, f.CustomerName = o.SubscriptionID, o.CustomerID, o.CustomerName
				break
			}
		}
	}
	return &rep, nil
}

// AdminMessage sends a customer a message written by an administrator (Telegram, else email).
func (s *Service) AdminMessage(ctx context.Context, admin *store.Customer, customerID int64, text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return userErr("напишите сообщение")
	}
	if len([]rune(text)) > 3000 {
		return userErr("слишком длинно: до 3000 символов")
	}
	c, err := store.GetCustomer(ctx, s.Store.Pool, customerID)
	if err != nil {
		return userErr("клиент не найден")
	}
	err = s.Notify.Deliver(ctx, c, Message{Text: escape(text), ButtonText: "Ответить", ButtonURL: s.Cfg.PublicURL + "/support",
		EmailSubject: "Сообщение от " + s.set().General.ShopName}, "auto")
	if errors.Is(err, ErrUnreachable) {
		return userErr("клиенту некуда написать: бот заблокирован, а почты нет")
	} else if err != nil {
		return userErr("не отправилось: " + s.Redact(err.Error()))
	}
	return store.AddEvent(ctx, s.Store.Pool, c.ID, "admin_message", map[string]any{"text": truncate(text, 500)}, &admin.ID)
}
