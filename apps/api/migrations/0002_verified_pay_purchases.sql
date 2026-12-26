CREATE TABLE store_verified_purchases (
    tenant_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    intent_id TEXT NOT NULL UNIQUE,
    sku TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES central_pay_orders (tenant_id, order_id)
) STRICT;
