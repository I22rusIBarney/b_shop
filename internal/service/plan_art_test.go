package service

import (
	"testing"

	"bshop/internal/store"
)

func TestPlanPictures(t *testing.T) {
	mk := func(id, price int64, art string) store.Plan {
		return store.Plan{ID: id, IsActive: true, Art: art, Periods: []store.Period{{Unit: "month", Amount: 1, Price: price}}}
	}
	plans := []store.Plan{mk(1, 14900, ""), mk(2, 29900, ""), mk(3, 39900, ""), mk(4, 49900, ""), mk(5, 100000, "")}
	got := planPictures(plans, 31)
	for id, want := range map[int64]string{1: "float", 2: "baby", 3: "premium", 4: "max", 5: "empire"} {
		if got[id] != want {
			t.Errorf("plan %d: %s, want %s", id, got[id], want)
		}
	}
	// Ten plans, two at the same price, one picked by hand: all different.
	plans = append(plans, mk(6, 9900, ""), mk(7, 10000, ""), mk(8, 15000, ""), mk(9, 15000, ""), mk(10, 500, "gift"))
	seen := map[string]int64{}
	for id, a := range planPictures(plans, 31) {
		if other := seen[a]; other != 0 {
			t.Errorf("plans %d and %d share %s", id, other, a)
		}
		seen[a] = id
	}
	if a := planPictures(plans, 31)[5]; a != "empire" {
		t.Errorf("dearest plan: %s", a)
	}
}
