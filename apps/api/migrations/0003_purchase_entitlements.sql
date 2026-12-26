ALTER TABLE central_pay_orders ADD COLUMN buyer_subject TEXT;

CREATE TABLE store_download_assets (
    tenant_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    object_key TEXT NOT NULL,
    object_etag TEXT NOT NULL,
    filename TEXT NOT NULL,
    PRIMARY KEY (tenant_id, product_id)
) STRICT;

CREATE TABLE store_purchase_entitlements (
    tenant_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    buyer_subject TEXT NOT NULL,
    object_key TEXT NOT NULL,
    object_etag TEXT NOT NULL,
    filename TEXT NOT NULL,
    revoked_at TEXT,
    PRIMARY KEY (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES store_verified_purchases (tenant_id, order_id)
) STRICT;
