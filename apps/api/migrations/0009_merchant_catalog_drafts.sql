CREATE TABLE store_merchant_owners (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    buyer_subject TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    PRIMARY KEY (tenant_id, merchant_id, buyer_subject)
) STRICT;

CREATE TABLE store_catalog_drafts (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    title TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    PRIMARY KEY (tenant_id, merchant_id, country_code, sku)
) STRICT;
