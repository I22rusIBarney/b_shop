package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"bshop/internal/settings"
	"bshop/internal/store"

	"github.com/google/uuid"
)

// auditRoute names a change for the admin journal; kind says what the {id} in the path is.
type auditRoute struct{ action, kind string }

// auditRoutes: every changing admin endpoint is either here or in auditSkip (checked by a test).
var auditRoutes = map[string]auditRoute{
	"PUT /api/admin/settings/{section}":                {"Настройки изменены", "settings"},
	"POST /api/admin/plans":                            {"Создан тариф", "new"},
	"PUT /api/admin/plans/{id}":                        {"Изменён тариф", "plan"},
	"DELETE /api/admin/plans/{id}":                     {"Удалён тариф", "plan"},
	"POST /api/admin/plans/{id}/default":               {"Тариф сделан основным", "plan"},
	"POST /api/admin/plans/reorder":                    {"Изменён порядок тарифов", ""},
	"PATCH /api/admin/customers/{id}":                  {"Изменён клиент", "customer"},
	"POST /api/admin/customers/{id}/logout":            {"Клиент выведен на всех устройствах", "customer"},
	"POST /api/admin/customers/{id}/message":           {"Сообщение клиенту", "customer"},
	"POST /api/admin/payments/reconcile":               {"Запущена сверка с ЮKassa", ""},
	"POST /api/admin/payments/{id}/check":              {"Платёж проверен в ЮKassa", "payment"},
	"POST /api/admin/payments/{id}/refund":             {"Возврат или отзыв покупки", "payment"},
	"POST /api/admin/customers/{id}/subscriptions":     {"Выдана подписка", "customer"},
	"POST /api/admin/subscriptions/{id}/days":          {"Изменён срок подписки", "sub"},
	"POST /api/admin/subscriptions/{id}/reset-traffic": {"Сброшен трафик", "sub"},
	"POST /api/admin/subscriptions/{id}/status":        {"Подписка включена или отключена", "sub"},
	"DELETE /api/admin/subscriptions/{id}":             {"Удалена подписка", "sub"},
	"POST /api/admin/subscriptions/{id}/autopay":       {"Запущено списание с карты", "sub"},
	"POST /api/admin/subscriptions/{id}/change":        {"Изменён тариф клиента", "sub"},
	"DELETE /api/admin/files/{id}":                     {"Удалён файл", ""},
	"POST /api/admin/banners":                          {"Создан баннер", "new"},
	"PUT /api/admin/banners/{id}":                      {"Изменён баннер", "banner"},
	"DELETE /api/admin/banners/{id}":                   {"Удалён баннер", "banner"},
	"POST /api/admin/banners/reorder":                  {"Изменён порядок баннеров", ""},
	"POST /api/admin/promos":                           {"Создан промокод", "new"},
	"PUT /api/admin/promos/{id}":                       {"Изменён промокод", "promo"},
	"DELETE /api/admin/promos/{id}":                    {"Удалён промокод", "promo"},
	"POST /api/admin/customers/{id}/promo":             {"Промокод применён за клиента", "customer"},
	"POST /api/admin/customers/{id}/bonus":             {"Начислены бонусные дни", "customer"},
	"POST /api/admin/customers/{id}/automations/stop":  {"Остановлены сценарии клиента", "customer"},
	"PATCH /api/admin/tickets/{id}":                    {"Изменено обращение", "ticket"},
	"POST /api/admin/support/kb-proposals/{id}":        {"Рассмотрена статья от ИИ", ""},
	"POST /api/admin/broadcasts/send":                  {"Запущена рассылка", "new"},
	"POST /api/admin/broadcasts/{id}/cancel":           {"Отменена рассылка", "broadcast"},
	"POST /api/admin/broadcasts/{id}/news":             {"Рассылка в «Новостях»", "broadcast"},
	"DELETE /api/admin/broadcasts/{id}":                {"Удалена рассылка", "broadcast"},
	"POST /api/admin/automations":                      {"Создан сценарий", "new"},
	"PUT /api/admin/automations/{id}":                  {"Изменён сценарий", "automation"},
	"POST /api/admin/automations/{id}/active":          {"Сценарий включён или выключен", "automation"},
	"DELETE /api/admin/automations/{id}":               {"Удалён сценарий", "automation"},
	"POST /api/admin/automations/import":               {"Загружены сценарии", ""},
	"POST /api/admin/import/rwp/apply":                 {"Перенос данных из старого бота", ""},
	"POST /api/admin/panel-sync":                       {"Синхронизация с панелью", ""},
	// The customer card uses the cabinet's own endpoint for this one.
	"POST /api/subscriptions/{id}/revoke": {"Перевыпущена ссылка подписки", "sub"},
}

// auditSkip: checks, previews, drafts and support replies change nothing worth a journal line.
var auditSkip = map[string]bool{
	"POST /api/admin/settings/{section}/test":       true,
	"POST /api/admin/files":                         true,
	"POST /api/admin/tickets/{id}/messages":         true,
	"POST /api/admin/tickets/{id}/suggest":          true,
	"POST /api/admin/ticket-messages/{id}/draft":    true,
	"POST /api/admin/tickets/files":                 true,
	"POST /api/admin/support/kb-proposals/generate": true,
	"POST /api/admin/notifications/test":            true,
	"POST /api/admin/broadcasts/audience":           true,
	"POST /api/admin/broadcasts/draft":              true,
	"POST /api/admin/broadcasts/test":               true,
	"POST /api/admin/automations/test-step":         true,
	"POST /api/admin/stats/leads/recompute":         true,
	"POST /api/admin/webhooks/test":                 true,
	"POST /api/admin/import/rwp/chunk":              true,
	"POST /api/admin/import/rwp/bot":                true,
	"POST /api/admin/import/rwp/cancel":             true,
}

type auditChange struct {
	Key  string `json:"key"`
	From string `json:"from,omitempty"`
	To   string `json:"to"`
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (w *statusWriter) WriteHeader(c int) {
	if w.code == 0 {
		w.code = c
	}
	w.ResponseWriter.WriteHeader(c)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// audited runs h and records what an administrator changed. A failed request is not recorded.
func (s *Server) audited(h http.HandlerFunc, w http.ResponseWriter, r *http.Request) {
	a, ok := auditRoutes[r.Pattern]
	if !ok || r.Method == http.MethodGet {
		h(w, r)
		return
	}
	var body []byte
	if r.Body != nil {
		// Read whole up to decode's own limit; anything longer is refused by the handler as before.
		body, _ = io.ReadAll(io.LimitReader(r.Body, 1<<20))
		r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(body), r.Body))
	}
	before, target, link := s.auditObject(r.Context(), a.kind, r)
	sw := &statusWriter{ResponseWriter: w}
	h(sw, r)
	if sw.code >= 400 {
		return
	}
	ctx := context.WithoutCancel(r.Context()) // the page may be closed already
	var in map[string]any
	_ = json.Unmarshal(body, &in)
	changes := []auditChange{}
	if before != nil && (r.Method == http.MethodPut || r.Method == http.MethodPatch) {
		after, _, _ := s.auditObject(ctx, a.kind, r)
		changes = auditDiff(before, after, in)
		if len(changes) == 0 {
			return // "Save" pressed with nothing changed
		}
	} else {
		changes = auditDiff(nil, in, nil)
	}
	if target == "" {
		for _, k := range []string{"name", "code", "title", "subject"} {
			if v, _ := in[k].(string); v != "" {
				target = cut(v, 80)
				break
			}
		}
	}
	details, _ := json.Marshal(changes)
	c := customer(r)
	if err := store.AddAdminLog(ctx, s.svc.Store.Pool, &store.AdminLogEntry{ActorID: &c.ID, ActorName: c.DisplayName(),
		Action: a.action, Target: target, Link: link, Details: details, IP: clientIP(r)}); err != nil {
		s.log.Error("admin journal", "err", err)
	}
}

// auditObject loads the current state of what is being changed, its name and a link to it.
func (s *Server) auditObject(ctx context.Context, kind string, r *http.Request) (state map[string]any, name, link string) {
	db := s.svc.Store.Pool
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	asMap := func(v any, err error) map[string]any {
		if err != nil {
			return nil
		}
		raw, _ := json.Marshal(v)
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		return m
	}
	str := func(k string) string { v, _ := state[k].(string); return cut(v, 80) }
	person := func(cid int64) (string, string) {
		c, err := store.GetCustomer(ctx, db, cid)
		if err != nil {
			return fmt.Sprintf("#%d", cid), ""
		}
		return c.DisplayName(), fmt.Sprintf("/admin/customers/%d", cid)
	}
	switch kind {
	case "settings":
		sec := r.PathValue("section")
		raw, err := s.svc.Settings.Public(sec)
		if err != nil {
			return nil, sec, ""
		}
		_ = json.Unmarshal(raw, &state)
		return state, sec, ""
	case "customer":
		c, err := store.GetCustomer(ctx, db, id)
		state = asMap(c, err)
		name, link = person(id)
	case "plan":
		p, err := store.GetPlan(ctx, db, id)
		state = asMap(p, err)
		name, link = str("name"), fmt.Sprintf("/admin/plans/%d", id)
	case "banner":
		b, err := store.GetBanner(ctx, db, id)
		state = asMap(b, err)
		name, link = str("title"), "/admin/banners"
	case "promo":
		p, err := store.GetPromo(ctx, db, id)
		state = asMap(p, err)
		name, link = str("code"), "/admin/promos"
	case "automation":
		a, err := store.GetAutomation(ctx, db, id)
		state = asMap(a, err)
		name, link = str("name"), "/admin/automations"
	case "broadcast":
		b, err := store.GetBroadcast(ctx, db, id)
		state = asMap(b, err)
		name, link = str("title"), "/admin/broadcasts"
	case "ticket":
		t, err := store.GetTicket(ctx, db, id)
		state = asMap(t, err)
		name, link = fmt.Sprintf("#%d %s", id, str("subject")), fmt.Sprintf("/admin/tickets/%d", id)
	case "sub":
		if sub, err := store.GetSubscription(ctx, db, id); err == nil {
			name, link = person(sub.CustomerID)
			name += " · " + sub.Title
		}
	case "payment":
		if pid, err := uuid.Parse(r.PathValue("id")); err == nil {
			if p, err := store.GetPayment(ctx, db, pid); err == nil {
				name, link = person(p.CustomerID)
				name += " · " + p.Title
			}
		}
	}
	return state, name, link
}

var (
	auditSecret  = regexp.MustCompile(`(?i)(secret|password|token|api_?key|^key$|private|webhook_url)`)
	auditURLAuth = regexp.MustCompile(`://[^/@\s]+@`)
	auditNoise   = map[string]bool{"updated_at": true, "created_at": true, "last_seen_at": true, "id": true, "key": true}
)

// auditDiff lists changed top-level fields; with before == nil it lists what was sent. Secrets are never written.
func auditDiff(before, after, sent map[string]any) []auditChange {
	keys := make([]string, 0, len(after))
	for k := range after {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := []auditChange{}
	for _, k := range keys {
		if auditNoise[k] {
			continue
		}
		if v, _ := after[k].(string); v == settings.Mask || auditSecret.MatchString(k) {
			if n, _ := sent[k].(string); (before == nil && v != "") || (n != "" && n != settings.Mask) {
				out = append(out, auditChange{Key: k, To: "изменено, значение скрыто"})
			}
			continue
		}
		to := auditValue(k, after[k])
		if before == nil {
			if to != "—" {
				out = append(out, auditChange{Key: k, To: to})
			}
			continue
		}
		a, _ := json.Marshal(before[k])
		b, _ := json.Marshal(after[k])
		if !bytes.Equal(a, b) {
			from := auditValue(k, before[k])
			if from == to {
				to += " (изменено)"
			}
			out = append(out, auditChange{Key: k, From: from, To: to})
		}
	}
	if len(out) > 40 {
		out = out[:40]
	}
	return out
}

func auditValue(key string, v any) string {
	switch x := v.(type) {
	case nil:
		return "—"
	case bool:
		if x {
			return "да"
		}
		return "нет"
	case float64:
		if strings.HasSuffix(key, "price") || strings.HasSuffix(key, "amount") {
			return strconv.FormatFloat(x/100, 'f', -1, 64) + " ₽"
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	case string:
		if x == "" {
			return "—"
		}
		return cut(auditURLAuth.ReplaceAllString(x, "://•••@"), 200)
	case []any:
		if len(x) == 0 {
			return "—"
		}
		parts := make([]string, 0, len(x))
		for _, it := range x {
			if m, ok := it.(map[string]any); ok && key == "periods" {
				unit, _ := m["unit"].(string)
				unit = map[string]string{"day": "дн.", "week": "нед.", "month": "мес.", "year": "г."}[unit]
				parts = append(parts, fmt.Sprintf("%v %s %s", m["amount"], unit, auditValue("price", m["price"])))
				continue
			}
			parts = append(parts, auditValue("", it))
		}
		return cut(strings.Join(parts, ", "), 300)
	default:
		return cut(auditJSON(v), 300)
	}
}

// auditJSON prints a nested object without the secrets inside it.
func auditJSON(v any) string {
	var clean func(any) any
	clean = func(v any) any {
		switch x := v.(type) {
		case map[string]any:
			m := make(map[string]any, len(x))
			for k, it := range x {
				if s, ok := it.(string); ok && s != "" && auditSecret.MatchString(k) {
					m[k] = "•••"
				} else {
					m[k] = clean(it)
				}
			}
			return m
		case []any:
			l := make([]any, len(x))
			for i := range x {
				l[i] = clean(x[i])
			}
			return l
		case string:
			return auditURLAuth.ReplaceAllString(x, "://•••@")
		}
		return v
	}
	raw, _ := json.Marshal(clean(v))
	return string(raw)
}

func cut(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

func (s *Server) auditAPI(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/admin/log", s.admin(s.handle(func(r *http.Request) (any, error) {
		q := r.URL.Query()
		actor, _ := strconv.ParseInt(q.Get("actor"), 10, 64)
		limit := min(max(qInt(r, "limit"), 1), 100)
		list, total, err := store.ListAdminLog(r.Context(), s.svc.Store.Pool, actor, strings.TrimSpace(q.Get("q")), limit, max(qInt(r, "offset"), 0))
		if err != nil {
			return nil, err
		}
		actors, err := store.AdminLogActors(r.Context(), s.svc.Store.Pool)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": list, "total": total, "actors": actors}, nil
	})))
}
