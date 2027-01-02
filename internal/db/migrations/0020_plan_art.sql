-- Картинка тарифа в кабинете вида «Озеро» (имя бобра, пусто — подобрать по цене).
ALTER TABLE plans ADD COLUMN IF NOT EXISTS art text NOT NULL DEFAULT '';
