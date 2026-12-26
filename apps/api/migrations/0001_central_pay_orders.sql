CREATE TABLE store_catalog (
    tenant_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    product_id TEXT NOT NULL,
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    PRIMARY KEY (tenant_id, sku, country_code)
) STRICT;

CREATE TABLE central_pay_orders (
    tenant_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    product_id TEXT NOT NULL,
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    idempotency_key TEXT NOT NULL UNIQUE,
    central_intent_id TEXT UNIQUE,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    PRIMARY KEY (tenant_id, order_id)
) STRICT;
