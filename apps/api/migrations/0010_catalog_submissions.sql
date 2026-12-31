CREATE TABLE store_catalog_submissions (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    title TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    withdrawn_at TEXT,
    PRIMARY KEY (tenant_id, merchant_id, submission_id)
) STRICT;

CREATE UNIQUE INDEX store_catalog_submissions_active_draft
ON store_catalog_submissions (tenant_id, merchant_id, country_code, sku)
WHERE withdrawn_at IS NULL;
