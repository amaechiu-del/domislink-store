-- Populated from an operator-verified Pay sandbox catalog snapshot.
CREATE TABLE store_pay_catalog_observations (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    observed_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, merchant_id, country_code, product_id)
) STRICT;

CREATE TABLE store_catalog_pay_matches (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    matched_by TEXT NOT NULL,
    matched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, merchant_id, submission_id),
    FOREIGN KEY (tenant_id, merchant_id, submission_id)
        REFERENCES store_catalog_submissions (tenant_id, merchant_id, submission_id)
) STRICT;
