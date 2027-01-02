package store

import (
	"context"
	"encoding/json"
	"time"
)

// AdminLogEntry is one change made in the admin panel.
type AdminLogEntry struct {
	ID        int64           `db:"id" json:"id"`
	ActorID   *int64          `db:"actor_id" json:"actor_id"`
	ActorName string          `db:"actor_name" json:"actor_name"`
	Action    string          `db:"action" json:"action"`
	Target    string          `db:"target" json:"target"`
	Link      string          `db:"link" json:"link"`
	Details   json.RawMessage `db:"details" json:"details"`
	IP        string          `db:"ip" json:"ip"`
	CreatedAt time.Time       `db:"created_at" json:"created_at"`
}

func AddAdminLog(ctx context.Context, db DB, e *AdminLogEntry) error {
	_, err := db.Exec(ctx, `INSERT INTO admin_log (actor_id, actor_name, action, target, link, details, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
		e.ActorID, e.ActorName, e.Action, e.Target, e.Link, e.Details, e.IP)
	return err
}

func ListAdminLog(ctx context.Context, db DB, actorID int64, q string, limit, offset int) ([]AdminLogEntry, int, error) {
	where := ` FROM admin_log WHERE ($1=0 OR actor_id=$1) AND ($2='' OR concat_ws(' ', action, target, actor_name, details::text) ILIKE '%'||$2||'%')`
	var total int
	if err := db.QueryRow(ctx, `SELECT count(*)`+where, actorID, q).Scan(&total); err != nil {
		return nil, 0, err
	}
	list, err := many[AdminLogEntry](db.Query(ctx, `SELECT *`+where+` ORDER BY id DESC LIMIT $3 OFFSET $4`, actorID, q, limit, offset))
	return list, total, err
}

// AdminLogActors lists everybody who appears in the log.
func AdminLogActors(ctx context.Context, db DB) (map[int64]string, error) {
	rows, err := db.Query(ctx, `SELECT DISTINCT ON (actor_id) actor_id, actor_name FROM admin_log WHERE actor_id IS NOT NULL ORDER BY actor_id, id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64]string{}
	for rows.Next() {
		var id int64
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			return nil, err
		}
		out[id] = name
	}
	return out, rows.Err()
}
