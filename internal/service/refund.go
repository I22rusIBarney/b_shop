package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"bshop/internal/remnawave"
	"bshop/internal/store"
	"bshop/internal/yookassa"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// RefundInfo tells the admin what can be given back for a payment and what would be taken from the customer.
type RefundInfo struct {
	Refunded  int64  `json:"refunded"`
	Left      int64  `json:"left"` // still refundable, kopecks
	NoRefund  string `json:"no_refund,omitempty"`
	Withdraw  string `json:"withdraw,omitempty"` // what will be taken back, in words
	NoTake    string `json:"no_withdraw,omitempty"`
	Withdrawn bool   `json:"withdrawn"`
}

type RefundRequest struct {
	// Key makes the request safe to repeat: the same key never refunds twice.
	Key      string `json:"key"`
	Amount   int64  `json:"amount"`   // kopecks, 0 = no money
	Withdraw bool   `json:"withdraw"` // take the purchase back
	Tell     bool   `json:"tell"`     // message the customer
}

type RefundResult struct {
	Info    *RefundInfo    `json:"info"`
	Payment *store.Payment `json:"payment"`
	// Pending: YooKassa accepted the refund and will finish it a little later.
	Pending bool `json:"pending"`
}

// takeBack is what withdrawing a purchase removes.
type takeBack struct {
	sub     *store.Subscription
	gift    bool
	days    int
	devices int
	until   time.Time
	text    string
}

// planTakeBack works out what a purchase gave and what is left of it.
func (s *Service) planTakeBack(ctx context.Context, db store.DB, p *store.Payment) (*takeBack, error) {
	if p.WithdrawnAt != nil {
		return nil, userErr("покупка уже отозвана")
	}
	if p.AppliedAt == nil {
		return nil, userErr("покупка не была выдана")
	}
	subID, days, planID := p.SubscriptionID, p.Days, p.PlanID
	switch p.Operation {
	case "buy", "renew", "autopay", "buy_for", "devices":
	case "gift":
		g, err := store.GiftOf(ctx, db, p.ID)
		if errors.Is(err, store.ErrNotFound) {
			return nil, userErr("подарок не найден")
		} else if err != nil {
			return nil, err
		}
		if g.Status == "canceled" {
			return nil, userErr("код подарка уже отменён")
		}
		if g.Status == "ready" {
			return &takeBack{gift: true, text: "Код подарка перестанет работать."}, nil
		}
		subID, days = g.SubscriptionID, g.Days
	case "change":
		return nil, userErr("смену тарифа отзывают вручную: «Тариф» в карточке клиента")
	default:
		return nil, userErr("докупленный трафик не отзывается: он действует до ближайшего сброса")
	}
	if subID == nil {
		return nil, userErr("подписка уже удалена")
	}
	sub, err := store.GetSubscriptionForUpdate(ctx, db, *subID)
	if errors.Is(err, store.ErrNotFound) {
		return nil, userErr("подписка уже удалена")
	} else if err != nil {
		return nil, err
	}
	if p.Operation == "devices" {
		n := min(p.ExtraDevices, sub.ExtraDevices)
		if n < 1 {
			return nil, userErr("этих устройств в подписке уже нет")
		}
		return &takeBack{sub: sub, devices: n, until: sub.ExpiresAt,
			text: fmt.Sprintf("Лимит устройств станет %d вместо %d.", sub.TotalDevices()-n, sub.TotalDevices())}, nil
	}
	left := daysLeft(sub.ExpiresAt)
	if left <= 0 {
		return nil, userErr("срок подписки уже закончился — отзывать нечего")
	}
	// The plan may have changed since: the days are worth their price, not their number.
	if planID != nil && sub.PlanID != nil && *planID != *sub.PlanID {
		dim := s.set().General.DaysInMonth
		was, err1 := store.GetPlan(ctx, db, *planID)
		now, err2 := store.GetPlan(ctx, db, *sub.PlanID)
		if err1 == nil && err2 == nil {
			days = revalue(days, was.MonthlyPrice(dim), now.MonthlyPrice(dim))
		}
	}
	t := &takeBack{sub: sub, days: min(days, left), until: sub.ExpiresAt.Add(-time.Duration(days) * 24 * time.Hour)}
	if soon := time.Now().UTC().Add(time.Minute); t.until.Before(soon) {
		t.until = soon
		t.text = "Подписка закончится сразу."
	} else {
		t.text = fmt.Sprintf("Снимем %s: подписка будет до %s.", plural(t.days, "день", "дня", "дней"),
			t.until.In(s.set().General.Location()).Format("02.01.2006"))
	}
	return t, nil
}

// withdrawPurchase takes the purchase back once: days, device slots or an unused gift code.
func (s *Service) withdrawPurchase(ctx context.Context, admin *store.Customer, id uuid.UUID) (*takeBack, error) {
	var t *takeBack
	err := s.Store.Tx(ctx, func(tx pgx.Tx) error {
		p, err := store.GetPaymentForUpdate(ctx, tx, id)
		if err != nil {
			return err
		}
		if t, err = s.planTakeBack(ctx, tx, p); err != nil {
			return err
		}
		if t.gift {
			if err := store.CancelGiftOf(ctx, tx, p.ID); err != nil {
				return err
			}
		} else {
			t.sub.ExtraDevices -= t.devices
			if t.sub.RWUserID != nil {
				limit := t.sub.TotalDevices()
				up := remnawave.UpdateUser{ID: *t.sub.RWUserID, ExpireAt: &t.until}
				if t.devices > 0 {
					up.HwidDeviceLimit = &limit
				}
				if _, err := s.Panel.UpdateUser(ctx, up); err != nil && !errors.Is(err, remnawave.ErrNotFound) {
					return fmt.Errorf("панель: %w", err)
				}
			}
			t.sub.ExpiresAt = t.until
			if err := store.UpdateSubscription(ctx, tx, t.sub); err != nil {
				return err
			}
			// Otherwise the card would be charged again as soon as the shortened period ends.
			if t.days > 0 {
				if err := store.StopAutopay(ctx, tx, t.sub.ID); err != nil {
					return err
				}
			}
		}
		if err := store.MarkWithdrawn(ctx, tx, p.ID); err != nil {
			return err
		}
		owner := p.CustomerID
		if t.sub != nil {
			owner = t.sub.CustomerID
		}
		return store.AddEvent(ctx, tx, owner, "purchase_withdrawn", map[string]any{"payment": p.ID, "title": p.Title,
			"days": t.days, "devices": t.devices, "gift": t.gift}, &admin.ID)
	})
	return t, err
}

// RefundInfo is read before the admin confirms anything.
func (s *Service) RefundInfo(ctx context.Context, id uuid.UUID) (*RefundInfo, error) {
	p, err := store.GetPayment(ctx, s.Store.Pool, id)
	if err != nil {
		return nil, userErr("платёж не найден")
	}
	in := &RefundInfo{Withdrawn: p.WithdrawnAt != nil}
	if yp, err := s.refundable(ctx, p); err != nil {
		var ue *UserError
		if !errors.As(err, &ue) {
			return nil, err
		}
		in.NoRefund = ue.Msg
	} else {
		if yp.RefundedAmount != nil {
			in.Refunded = yp.RefundedAmount.ToKopecks()
		}
		in.Left = max(0, yp.Amount.ToKopecks()-in.Refunded)
		if in.Left == 0 {
			in.NoRefund = "деньги уже возвращены полностью"
		}
	}
	err = s.Store.Tx(ctx, func(tx pgx.Tx) error {
		t, err := s.planTakeBack(ctx, tx, p)
		if err != nil {
			return err
		}
		in.Withdraw = t.text
		return nil
	})
	var ue *UserError
	if errors.As(err, &ue) {
		in.NoTake = ue.Msg
	} else if err != nil {
		return nil, err
	}
	return in, nil
}

// refundable returns the YooKassa payment money can be returned from.
func (s *Service) refundable(ctx context.Context, p *store.Payment) (*yookassa.Payment, error) {
	if p.Provider != "yookassa" || p.ProviderRef == nil || p.Amount == 0 {
		return nil, userErr("оплата прошла не через ЮKassa — возвращать нечего")
	}
	gw, err := s.gateway()
	if err != nil {
		return nil, err
	}
	yp, err := gw.GetPayment(ctx, *p.ProviderRef)
	if err != nil {
		return nil, userErr(s.Redact("ЮKassa: " + err.Error()))
	}
	if yp.Status != "succeeded" {
		return nil, userErr("платёж не оплачен")
	}
	return yp, nil
}

// AdminRefund returns money through YooKassa and/or takes the purchase back.
func (s *Service) AdminRefund(ctx context.Context, admin *store.Customer, id uuid.UUID, req RefundRequest) (*RefundResult, error) {
	defer s.lock("admin-refund:" + id.String())()
	p, err := store.GetPayment(ctx, s.Store.Pool, id)
	if err != nil {
		return nil, userErr("платёж не найден")
	}
	if req.Amount == 0 && !req.Withdraw {
		return nil, userErr("выберите, что сделать: вернуть деньги, отозвать покупку или всё вместе")
	}
	if req.Withdraw { // fail before any money moves
		if err := s.Store.Tx(ctx, func(tx pgx.Tx) error { _, err := s.planTakeBack(ctx, tx, p); return err }); err != nil {
			return nil, err
		}
	}
	res := &RefundResult{}
	if req.Amount != 0 {
		if _, err := uuid.Parse(req.Key); err != nil {
			return nil, userErr("обновите страницу и попробуйте ещё раз")
		}
		if req.Amount < 100 {
			return nil, userErr("минимальный возврат 1 ₽")
		}
		yp, err := s.refundable(ctx, p)
		if err != nil {
			return nil, err
		}
		done := int64(0)
		if yp.RefundedAmount != nil {
			done = yp.RefundedAmount.ToKopecks()
		}
		if left := yp.Amount.ToKopecks() - done; req.Amount > left {
			return nil, userErr("можно вернуть не больше " + rub(left))
		}
		gw, err := s.gateway()
		if err != nil {
			return nil, err
		}
		r, err := gw.CreateRefund(ctx, req.Key, *p.ProviderRef, yookassa.Kopecks(req.Amount))
		if err != nil {
			return nil, userErr(s.Redact("ЮKassa не приняла возврат: " + err.Error()))
		}
		_ = store.AddEvent(ctx, s.Store.Pool, p.CustomerID, "refund_requested",
			map[string]any{"payment": p.ID, "amount": req.Amount, "refund": r.ID}, &admin.ID)
		switch r.Status {
		case "succeeded":
			total := done + r.Amount.ToKopecks()
			if again, err := gw.GetPayment(ctx, *p.ProviderRef); err == nil && again.RefundedAmount != nil {
				total = max(total, again.RefundedAmount.ToKopecks())
			}
			if err := s.onRefund(ctx, p, r.ID, r.Amount.ToKopecks(), total); err != nil {
				s.Log.Error("record refund", "payment", p.ID, "err", err) // the webhook repeats it
			}
		case "canceled":
			return nil, userErr("ЮKassa отклонила возврат. Подробности — в личном кабинете ЮKassa")
		default:
			res.Pending = true
		}
	}
	var took *takeBack
	if req.Withdraw {
		took, err = s.withdrawPurchase(ctx, admin, id)
		var ue *UserError
		if errors.As(err, &ue) && p.Operation == "gift" && req.Amount != 0 {
			err = nil // a full refund has already cancelled the unused code
		}
		if err != nil {
			if req.Amount != 0 {
				return nil, userErr("Деньги возвращены, но покупку отозвать не удалось: " + s.Redact(err.Error()) + ". Повторите только отзыв")
			}
			return nil, err
		}
	}
	if req.Tell {
		s.tellRefund(ctx, p, req.Amount, took)
	}
	if res.Payment, err = store.GetPayment(ctx, s.Store.Pool, id); err != nil {
		return nil, err
	}
	res.Info, err = s.RefundInfo(ctx, id)
	return res, err
}

func (s *Service) tellRefund(ctx context.Context, p *store.Payment, amount int64, took *takeBack) {
	c, err := store.GetCustomer(ctx, s.Store.Pool, p.CustomerID)
	if err != nil {
		return
	}
	text := fmt.Sprintf("Покупка <b>%s</b> отменена.", escape(p.Title))
	subject := "Покупка отменена"
	if amount > 0 {
		subject = "Возврат денег"
		text = fmt.Sprintf("↩️ Возвращаем <b>%s</b> за <b>%s</b>. Деньги придут туда же, откуда платили. Срок зависит от банка, обычно несколько дней.",
			rub(amount), escape(p.Title))
	}
	if took != nil && took.sub != nil && took.sub.CustomerID == c.ID {
		text += "\n\n" + map[bool]string{true: "Подписка закончилась.", false: "Подписка теперь до " +
			took.until.In(s.set().General.Location()).Format("02.01.2006") + "."}[time.Until(took.until) < time.Hour]
	}
	s.Notify.Customer(ctx, c, Message{Text: text, ButtonText: "Открыть кабинет", ButtonURL: s.Cfg.PublicURL + "/", EmailSubject: subject})
}
