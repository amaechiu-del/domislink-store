CREATE TABLE store_inventory_counts (
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    country_code TEXT NOT NULL,
    sku TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    units INTEGER CHECK (units IS NULL OR units BETWEEN 0 AND 1000000),
    changed_by TEXT NOT NULL CHECK (length(changed_by) BETWEEN 1 AND 255),
    changed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (tenant_id, merchant_id, country_code, sku, revision),
    FOREIGN KEY (tenant_id, merchant_id, country_code, sku)
        REFERENCES store_catalog_drafts (tenant_id, merchant_id, country_code, sku)
) STRICT;
