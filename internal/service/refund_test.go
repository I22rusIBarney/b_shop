package service_test

import (
	"context"
	"testing"

	"bshop/internal/service"
	"bshop/internal/store"

	"github.com/google/uuid"
)

func TestAdminRefund(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	mustSet(t, e, "general", `{"timezone":"Asia/Barnaul","days_in_month":30}`)
	mustSet(t, e, "gifts", `{"enabled":true}`)
	plan := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1, ExtraDevicesAllowed: true, ExtraDevicePrice: 5000,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 30000}, {Unit: "month", Amount: 3, Price: 80000}}})
	admin, c := login(t, e, 8001, ""), login(t, e, 8002, "")
	first := buyPaid(t, e, c, plan, 0, 0)
	id := *first.SubscriptionID
	second := buyPaid(t, e, c, plan, 1, id)

	info, err := e.svc.RefundInfo(ctx, second.ID)
	if err != nil || info.Left != second.Amount || info.Withdraw == "" {
		t.Fatalf("info %+v, %v", info, err)
	}
	// Part of the money, the purchase stays.
	key := uuid.NewString()
	for range 2 { // a double tap
		if _, err := e.svc.AdminRefund(ctx, admin, second.ID, service.RefundRequest{Key: key, Amount: 20000}); err != nil {
			t.Fatal(err)
		}
	}
	info, _ = e.svc.RefundInfo(ctx, second.ID)
	if info.Refunded != 20000 || info.Left != second.Amount-20000 {
		t.Fatalf("after partial: %+v", info)
	}
	if _, err := e.svc.AdminRefund(ctx, admin, second.ID, service.RefundRequest{Key: uuid.NewString(), Amount: second.Amount}); err == nil {
		t.Fatal("refunded more than is left")
	}
	// The rest together with the purchase: the subscription goes back to the first month, autopay stops.
	if _, err := e.pool.Exec(ctx, `UPDATE subscriptions SET autopay=true WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	res, err := e.svc.AdminRefund(ctx, admin, second.ID, service.RefundRequest{Key: uuid.NewString(), Amount: info.Left, Withdraw: true, Tell: true})
	if err != nil {
		t.Fatal(err)
	}
	sb, d := subDays(t, e, id)
	if res.Payment.Status != "refunded" || !res.Info.Withdrawn || !aboutDays(d, 30) || sb.Autopay {
		t.Fatalf("status %s, withdrawn %v, days %d, autopay %v", res.Payment.Status, res.Info.Withdrawn, d, sb.Autopay)
	}
	if u := e.panel.users[*sb.RWUserID]; !u.ExpireAt.Equal(sb.ExpiresAt) {
		t.Fatalf("panel %v, ours %v", u.ExpireAt, sb.ExpiresAt)
	}
	if _, err := e.svc.AdminRefund(ctx, admin, second.ID, service.RefundRequest{Withdraw: true}); err == nil {
		t.Fatal("withdrawn twice")
	}
	// Without money: device slots.
	slot, err := e.svc.BuyDevices(ctx, c, id, service.DevicesRequest{Count: 1, Method: "sbp"})
	if err != nil {
		t.Fatal(err)
	}
	confirm(t, e, slot)
	if _, err := e.svc.AdminRefund(ctx, admin, slot.PaymentID, service.RefundRequest{Withdraw: true}); err != nil {
		t.Fatal(err)
	}
	if sb, d := subDays(t, e, id); sb.ExtraDevices != 0 || !aboutDays(d, 30) {
		t.Fatalf("extra %d, days %d", sb.ExtraDevices, d)
	}
	// An unused gift with a full refund.
	gift, err := e.svc.BuyGift(ctx, c, service.GiftRequest{PlanID: plan.ID, PeriodID: plan.Periods[0].ID, Method: "sbp"})
	if err != nil {
		t.Fatal(err)
	}
	p, _ := store.GetPayment(ctx, e.pool, gift.PaymentID)
	e.gw.succeed(*p.ProviderRef, "sbp")
	notify(t, e, *p.ProviderRef)
	if _, err := e.svc.AdminRefund(ctx, admin, p.ID, service.RefundRequest{Key: uuid.NewString(), Amount: p.Amount, Withdraw: true}); err != nil {
		t.Fatal(err)
	}
	if g, _ := e.svc.ListGifts(ctx, c); g[0].Status != "canceled" {
		t.Fatal(g[0].Status)
	}
}

func TestLogoutEverywhere(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	c := login(t, e, 8101, "")
	for _, tok := range []string{"a", "b", "c"} {
		if err := store.CreateSession(ctx, e.pool, tok, c.ID, "email", "ua", "1.1.1.1", 1e12); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := e.svc.LogoutEverywhere(ctx, c.ID, "b", nil); err != nil {
		t.Fatal(err)
	}
	list, _ := store.ListSessions(ctx, e.pool, c.ID, "b")
	if len(list) != 1 || !list[0].Current {
		t.Fatalf("%+v", list)
	}
}
