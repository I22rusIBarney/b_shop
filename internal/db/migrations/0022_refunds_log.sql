-- Покупку отозвали (с возвратом денег или без) — второй раз снять те же дни нельзя.
ALTER TABLE payments ADD COLUMN withdrawn_at timestamptz;

-- Журнал изменений в админке: кто, что и когда.
CREATE TABLE admin_log (
    id         bigserial PRIMARY KEY,
    actor_id   bigint REFERENCES customers (id) ON DELETE SET NULL,
    actor_name text        NOT NULL DEFAULT '',
    action     text        NOT NULL,
    target     text        NOT NULL DEFAULT '',
    link       text        NOT NULL DEFAULT '',
    details    jsonb       NOT NULL DEFAULT '[]',
    ip         text        NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_log_actor_idx ON admin_log (actor_id, id DESC);
