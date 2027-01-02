-- Доп. устройства, учтённые в цене продления (NULL — старые заказы): если до оплаты их стало больше, срок пересчитывается.
ALTER TABLE payments ADD COLUMN priced_devices int;

-- Возврат денег за неактивированный подарок отменяет код.
ALTER TABLE gifts DROP CONSTRAINT gifts_status_check;
ALTER TABLE gifts ADD CONSTRAINT gifts_status_check CHECK (status IN ('ready', 'redeemed', 'canceled'));

-- Реферальный код из ссылки для браузера, пока клиент входит через Яндекс или VK.
ALTER TABLE oauth_states ADD COLUMN start_param text NOT NULL DEFAULT '';
