package service_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"bshop/internal/store"
)

func TestGuardMatchesCustomers(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	plan := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1, Periods: []store.Period{{Unit: "month", Amount: 1, Price: 10000}}})
	c := login(t, e, 9001, "")
	sub, _ := store.GetSubscription(ctx, e.pool, *buyPaid(t, e, c, plan, 0, 0).SubscriptionID)
	calls := 0
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer good" {
			w.WriteHeader(401)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"group": "BobrGO", "on": true, "at": 1798501780.527, "users": nil, "found": []map[string]any{
			{"key": strconv.FormatInt(*sub.RWUserID, 10), "name": "x", "level": "crit", "reasons": []string{"сверх лимита"}, "limit": 1},
			{"key": "someone", "name": "stranger", "level": "warn", "reasons": []string{"r"}, "limit": nil}}})
	}))
	defer srv.Close()
	e.svc.GuardClient = srv.Client()
	mustSet(t, e, "guard", `{"enabled":true,"url":"","key":" `+srv.URL+`#good "}`) // one code for both fields
	for range 3 {
		rep, err := e.svc.Guard(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if rep.Found[0].CustomerID != c.ID || rep.Found[0].SubscriptionID != sub.ID || rep.Found[1].CustomerID != 0 || rep.At != 1798501780 {
			t.Fatalf("%+v", rep.Found)
		}
	}
	if calls != 1 {
		t.Fatalf("asked BobrNet %d times", calls)
	}
	mustSet(t, e, "guard", `{"enabled":true,"url":"`+srv.URL+`","key":"bad"}`)
	if _, err := e.svc.Guard(ctx); err == nil || !strings.Contains(err.Error(), "ключ") {
		t.Fatal(err)
	}
	if err := e.svc.Settings.Update(ctx, "guard", json.RawMessage(`{"enabled":true,"url":"http://insecure","key":"k"}`)); err == nil {
		t.Fatal("plain http accepted")
	}
}
