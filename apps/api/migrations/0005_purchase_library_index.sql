CREATE INDEX store_purchase_entitlements_active_buyer
ON store_purchase_entitlements (tenant_id, buyer_subject, order_id)
WHERE revoked_at IS NULL;
