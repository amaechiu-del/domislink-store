ALTER TABLE store_verified_purchases ADD COLUMN refunded_at TEXT;

CREATE INDEX store_verified_purchases_unrefunded
ON store_verified_purchases (tenant_id, order_id)
WHERE refunded_at IS NULL;

CREATE TABLE store_refund_sweep_state (
    tenant_id TEXT PRIMARY KEY,
    after_order_id TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL DEFAULT 0
) STRICT;
