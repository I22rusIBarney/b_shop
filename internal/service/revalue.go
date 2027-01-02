package service

import (
	"time"

	"bshop/internal/store"
)

// An order is priced when it is created but applied when it is paid, and in between the subscription may change:
// open two checkouts, extend the cheap plan for three years in one, then pay the old "upgrade for one day" in the
// other. The functions below keep the value of what was paid: days nobody paid for at the new price are converted
// by the ratio of prices instead of being handed over one to one.

// revalue converts days worth `from` per month into days worth `to` per month.
func revalue(days int, from, to int64) int {
	if days <= 0 || from <= 0 || to <= 0 || from == to {
		return max(days, 0)
	}
	return int(int64(days) * from / to)
}

func inDays(n int) time.Time { return time.Now().UTC().Add(time.Duration(n) * 24 * time.Hour) }

// renewExpiry: new expiry for a paid renewal. cur is the subscription's plan now (nil if unknown).
func renewExpiry(sub *store.Subscription, cur, plan *store.Plan, pay *store.Payment, dim int) time.Time {
	days := pay.Days
	left := daysLeft(sub.ExpiresAt)
	if sub.Kind == "paid" && cur != nil && cur.ID != plan.ID {
		// Another plan: the days left were paid at that plan's price.
		return inDays(revalue(left, cur.MonthlyPrice(dim), plan.MonthlyPrice(dim)) + days)
	}
	if cur != nil && cur.ID == plan.ID && pay.PricedDevices != nil && sub.ExtraDevices > *pay.PricedDevices && pay.BaseAmount > 0 {
		// Device slots bought after this order was opened were not in its price.
		more := plan.ExtraDevicePrice * int64(sub.ExtraDevices-*pay.PricedDevices) * int64(days) / int64(dim)
		days = max(1, revalue(days, pay.BaseAmount, pay.BaseAmount+more))
	}
	return newExpire(sub.ExpiresAt, days)
}

// upgradeExpiry: expiry after a paid plan change that was priced for pay.Days days.
func upgradeExpiry(sub *store.Subscription, cur, plan *store.Plan, pay *store.Payment, dim int) time.Time {
	left := daysLeft(sub.ExpiresAt)
	same := cur != nil && pay.FromPlanID != nil && cur.ID == *pay.FromPlanID
	if cur == nil || (same && left <= pay.Days+1) {
		return sub.ExpiresAt
	}
	newM := plan.MonthlyPrice(dim)
	if newM <= 0 {
		return sub.ExpiresAt
	}
	if same {
		return inDays(pay.Days + revalue(left-pay.Days, cur.MonthlyPrice(dim), newM))
	}
	// The plan has changed meanwhile: what is left plus what was paid, both in days of the new plan.
	return inDays(revalue(left, cur.MonthlyPrice(dim), newM) + int(pay.BaseAmount*int64(dim)/newM))
}

// devicesExpiry: expiry after buying n device slots that were priced for pay.Days days.
func devicesExpiry(sub *store.Subscription, plan *store.Plan, pay *store.Payment, dim int) time.Time {
	left := daysLeft(sub.ExpiresAt)
	if left <= pay.Days+1 {
		return sub.ExpiresAt
	}
	now := plan.MonthlyPrice(dim) + plan.ExtraDevicePrice*int64(sub.ExtraDevices)
	return inDays(pay.Days + revalue(left-pay.Days, now, now+plan.ExtraDevicePrice*int64(pay.ExtraDevices)))
}
