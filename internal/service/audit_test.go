package service_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"bshop/internal/auth"
	"bshop/internal/service"
	"bshop/internal/store"
	"bshop/internal/yookassa"
)

func subDays(t *testing.T, e *env, id int64) (*store.Subscription, int) {
	t.Helper()
	sb, err := store.GetSubscription(context.Background(), e.pool, id)
	if err != nil {
		t.Fatal(err)
	}
	return sb, int((time.Until(sb.ExpiresAt).Hours() + 12) / 24)
}

func aboutDays(a, b int) bool { return a-b <= 1 && b-a <= 1 }

// Orders opened before the subscription changed must not hand out expensive days at an old price.
func TestStaleOrdersKeepValue(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	mustSet(t, e, "general", `{"timezone":"Asia/Barnaul","days_in_month":30}`)
	low := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1, ExtraDevicesAllowed: true, ExtraDevicePrice: 10000,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 10000}, {Unit: "month", Amount: 10, Price: 100000}}})
	top := createPlan(t, e, store.Plan{Name: "Макс", IsActive: true, DeviceLimit: 9,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 50000}}})

	t.Run("upgrade paid after a long renewal", func(t *testing.T) {
		c := login(t, e, 7001, "")
		id := *buyPaid(t, e, c, low, 0, 0).SubscriptionID
		up, err := e.svc.ChangePlan(ctx, c, id, service.ChangeRequest{PlanID: top.ID, Mode: "upgrade", Method: "sbp"})
		if err != nil {
			t.Fatal(err)
		}
		buyPaid(t, e, c, low, 1, id) // +300 days of the cheap plan
		confirm(t, e, up)
		sb, d := subDays(t, e, id)
		if *sb.PlanID != top.ID || !aboutDays(d, 30+300/5) {
			t.Fatalf("plan %d, days %d, want about 90", *sb.PlanID, d)
		}
	})
	t.Run("plain upgrade keeps the date", func(t *testing.T) {
		c := login(t, e, 7002, "")
		id := *buyPaid(t, e, c, low, 0, 0).SubscriptionID
		before, _ := subDays(t, e, id)
		up, err := e.svc.ChangePlan(ctx, c, id, service.ChangeRequest{PlanID: top.ID, Mode: "upgrade", Method: "sbp"})
		if err != nil {
			t.Fatal(err)
		}
		confirm(t, e, up)
		if after, _ := subDays(t, e, id); !after.ExpiresAt.Equal(before.ExpiresAt) {
			t.Fatalf("expiry moved: %v → %v", before.ExpiresAt, after.ExpiresAt)
		}
	})
	t.Run("trial turned into two plans at once", func(t *testing.T) {
		c := login(t, e, 7003, "")
		mustSet(t, e, "trial", `{"enabled":true,"days":3,"plan_id":`+itoa(low.ID)+`}`)
		tr, err := e.svc.ActivateTrial(ctx, c)
		if err != nil {
			t.Fatal(err)
		}
		a, err := e.svc.Buy(ctx, c, service.BuyRequest{PlanID: low.ID, PeriodID: low.Periods[1].ID, SubscriptionID: tr.ID, Method: "sbp"})
		if err != nil {
			t.Fatal(err)
		}
		b, err := e.svc.Buy(ctx, c, service.BuyRequest{PlanID: top.ID, PeriodID: top.Periods[0].ID, SubscriptionID: tr.ID, Method: "sbp"})
		if err != nil {
			t.Fatal(err)
		}
		confirm(t, e, a)
		confirm(t, e, b)
		if sb, d := subDays(t, e, tr.ID); *sb.PlanID != top.ID || !aboutDays(d, 303/5+30) {
			t.Fatalf("plan %d, days %d, want about 90", *sb.PlanID, d)
		}
	})
	t.Run("device slot bought around a renewal", func(t *testing.T) {
		for i, slotFirst := range []bool{true, false} {
			c := login(t, e, 7004+int64(i), "")
			id := *buyPaid(t, e, c, low, 0, 0).SubscriptionID
			slot, err := e.svc.BuyDevices(ctx, c, id, service.DevicesRequest{Count: 1, Method: "sbp"})
			if err != nil {
				t.Fatal(err)
			}
			ren, err := e.svc.Buy(ctx, c, service.BuyRequest{PlanID: low.ID, PeriodID: low.Periods[1].ID, SubscriptionID: id, Method: "sbp"})
			if err != nil {
				t.Fatal(err)
			}
			if slotFirst {
				confirm(t, e, slot)
				confirm(t, e, ren)
			} else {
				confirm(t, e, ren)
				confirm(t, e, slot)
			}
			sb, d := subDays(t, e, id)
			if sb.ExtraDevices != 1 || !aboutDays(d, 30+150) { // the slot costs as much as the plan: half the days
				t.Fatalf("slotFirst=%v: extra %d, days %d, want about 180", slotFirst, sb.ExtraDevices, d)
			}
			// A renewal ordered afterwards already pays for the slot.
			buyPaid(t, e, c, low, 0, id)
			if _, d2 := subDays(t, e, id); !aboutDays(d2, d+30) {
				t.Fatalf("normal renewal gave %d days", d2-d)
			}
		}
	})
}

func itoa(n int64) string {
	s := ""
	for ; n > 0; n /= 10 {
		s = string(rune('0'+n%10)) + s
	}
	return s
}

func TestFreePromoUsedOnceInParallel(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	plan := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 10000}}})
	c := login(t, e, 7101, "")
	if _, err := e.pool.Exec(ctx, `INSERT INTO promo_codes (code, kind, value) VALUES ('FREE100', 'discount', 100)`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.RedeemPromo(ctx, c, "FREE100", 0); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = e.svc.Buy(ctx, c, service.BuyRequest{PlanID: plan.ID, PeriodID: plan.Periods[0].ID, Method: "sbp"})
		}()
	}
	wg.Wait()
	if subs, _ := store.ListSubscriptions(ctx, e.pool, c.ID); len(subs) != 1 {
		t.Fatalf("one free code gave %d subscriptions", len(subs))
	}
}

func TestRefundCancelsUnusedGift(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	mustSet(t, e, "gifts", `{"enabled":true}`)
	plan := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 10000}}})
	payer, friend := login(t, e, 7201, ""), login(t, e, 7202, "")
	res, err := e.svc.BuyGift(ctx, payer, service.GiftRequest{PlanID: plan.ID, PeriodID: plan.Periods[0].ID, Method: "sbp"})
	if err != nil {
		t.Fatal(err)
	}
	e.gw.succeed("yk-1", "sbp")
	notify(t, e, "yk-1")
	e.gw.refunds["r-1"] = &yookassa.Refund{ID: "r-1", PaymentID: "yk-1", Status: "succeeded", Amount: yookassa.Kopecks(res.Amount)}
	var n yookassa.Notification
	n.Event, n.Object.ID = "refund.succeeded", "r-1"
	if err := e.svc.HandleYooKassaNotification(ctx, n); err != nil {
		t.Fatal(err)
	}
	gifts, _ := e.svc.ListGifts(ctx, payer)
	if gifts[0].Status != "canceled" {
		t.Fatalf("status %s", gifts[0].Status)
	}
	if _, err := e.svc.RedeemGift(ctx, friend, gifts[0].Code); err == nil {
		t.Fatal("refunded gift activated")
	}
}

// Customer numbers repeat after a reinstall: an existing panel user with "our" name may belong to someone else.
func TestForeignPanelUserIsNotTaken(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	plan := createPlan(t, e, store.Plan{Name: "Мини", IsActive: true, DeviceLimit: 1,
		Periods: []store.Period{{Unit: "month", Amount: 1, Price: 10000}}})
	mustSet(t, e, "trial", `{"enabled":true,"days":3,"plan_id":`+itoa(plan.ID)+`}`)
	a := login(t, e, 7301, "")
	first, err := e.svc.ActivateTrial(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.pool.Exec(ctx, `TRUNCATE customers RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	b := login(t, e, 7302, "")
	if b.ID != a.ID {
		t.Fatalf("ids differ: %d %d", a.ID, b.ID)
	}
	second, err := e.svc.ActivateTrial(ctx, b)
	if err != nil {
		t.Fatal(err)
	}
	if *second.RWUserID == *first.RWUserID {
		t.Fatal("another person's panel user was handed over")
	}
}

func TestEmailCodeAttemptsAndReferral(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	mustSet(t, e, "auth", `{"telegram_enabled":true,"email_enabled":true,"session_days":30,"otp_ttl_seconds":600,"otp_max_attempts":5}`)
	friend := login(t, e, 7401, "")
	put := func(mail, code string) {
		if err := store.PutEmailCode(ctx, e.pool, mail, []byte(e.svc.Box.Sign("otp|"+mail+"|"+code)), 10*time.Minute); err != nil {
			t.Fatal(err)
		}
	}
	put("a@example.com", "123456")
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = e.svc.VerifyEmailCode(ctx, "a@example.com", "000000", service.LoginMeta{})
		}()
	}
	wg.Wait()
	rec, err := store.GetEmailCode(ctx, e.pool, "a@example.com")
	if err != nil || rec.Attempts != 5 {
		t.Fatalf("attempts %+v, %v", rec, err)
	}
	if _, err := e.svc.VerifyEmailCode(ctx, "a@example.com", "123456", service.LoginMeta{}); err == nil {
		t.Fatal("code accepted after the attempts ran out")
	}

	// The browser referral link works for email logins; a code signs in once.
	put("b@example.com", "123456")
	s, err := e.svc.VerifyEmailCode(ctx, "b@example.com", "123456", service.LoginMeta{StartParam: "ref_" + *friend.RefCode})
	if err != nil {
		t.Fatal(err)
	}
	if s.Customer.ReferrerID == nil || *s.Customer.ReferrerID != friend.ID {
		t.Fatalf("referrer %v", s.Customer.ReferrerID)
	}
	if _, err := e.svc.VerifyEmailCode(ctx, "b@example.com", "123456", service.LoginMeta{}); err == nil {
		t.Fatal("code used twice")
	}

	// Unlinking the mailbox really takes its access away.
	id := s.Customer.ID
	if _, err := e.svc.Login(ctx, &auth.Profile{Provider: "vk", Subject: "42", Display: "Иван"}, service.LoginMeta{LinkTo: &id}); err != nil {
		t.Fatal(err)
	}
	ids, _ := store.ListIdentities(ctx, e.pool, id)
	for _, i := range ids {
		if i.Provider == "email" {
			if err := e.svc.UnlinkIdentity(ctx, id, i.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	put("b@example.com", "654321")
	s2, err := e.svc.VerifyEmailCode(ctx, "b@example.com", "654321", service.LoginMeta{})
	if err != nil {
		t.Fatal(err)
	}
	if s2.Customer.ID == id {
		t.Fatal("unlinked mailbox still opens the account")
	}
}

func TestOAuthLinkNeedsSameBrowser(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	mustSet(t, e, "auth", `{"telegram_enabled":true,"yandex_enabled":true,"yandex_client_id":"x","yandex_secret":"y","session_days":30}`)
	c := login(t, e, 7501, "")
	_, state, err := e.svc.OAuthStart(ctx, "yandex", &c.ID, "/profile", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := e.svc.OAuthCallback(ctx, "yandex", "code", state, "", service.LoginMeta{}); err == nil ||
		err.Error() != "привязка начата в другом браузере — откройте кабинет здесь и повторите" {
		t.Fatalf("link accepted from another browser: %v", err)
	}
}
