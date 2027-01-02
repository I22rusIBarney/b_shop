package service

import (
	"sort"

	"bshop/internal/store"
)

// Pictures given to plans that have none picked in the admin, by the number of such plans: from the cheapest to the
// dearest, every plan its own. The names are files in web/public/lake.
var (
	artTop   = []string{"float", "baby", "premium", "max", "empire"}
	artExtra = []string{"green", "pink", "blue", "red", "white", "diamond"}
)

// planPictures names the beaver of every plan. The whole plan list decides, not what one customer sees,
// so a plan keeps its picture on every page.
func planPictures(plans []store.Plan, dim int) map[int64]string {
	out := map[int64]string{}
	taken := map[string]bool{}
	var auto []*store.Plan
	for i := range plans {
		p := &plans[i]
		switch {
		case p.Art != "":
			out[p.ID] = p.Art
			taken[p.Art] = true
		case p.IsActive && !p.IsTrial && len(p.Periods) > 0:
			auto = append(auto, p)
		}
	}
	free := func(list []string) (r []string) {
		for _, a := range list {
			if !taken[a] {
				r = append(r, a)
			}
		}
		return r
	}
	top, extra := free(artTop), free(artExtra)
	sort.SliceStable(auto, func(i, j int) bool {
		a, b := auto[i].MonthlyPrice(dim), auto[j].MonthlyPrice(dim)
		return a < b || a == b && auto[i].ID < auto[j].ID
	})
	// Dear plans get the special beavers, the plain coloured ones go to the cheap end.
	if len(auto) <= len(top) {
		top = top[len(top)-len(auto):]
	}
	need := min(max(len(auto)-len(top), 0), len(extra))
	pool := append(append([]string{}, extra[:need]...), top...)
	for i, p := range auto {
		if len(pool) == 0 {
			out[p.ID] = "float"
		} else {
			out[p.ID] = pool[i%len(pool)]
		}
	}
	for i := range plans { // inactive plans may still be somebody's current one
		if out[plans[i].ID] == "" {
			out[plans[i].ID] = "float"
		}
	}
	return out
}
