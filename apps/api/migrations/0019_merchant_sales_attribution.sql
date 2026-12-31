-- Snapshot merchant identity on new sandbox orders. Historical attribution is
-- intentionally not inferred from the mutable catalog.
ALTER TABLE central_pay_orders ADD COLUMN sandbox_merchant_id TEXT;
CREATE INDEX store_orders_by_merchant ON central_pay_orders
  (tenant_id,sandbox_merchant_id,country_code,currency,order_id)
  WHERE sandbox_merchant_id IS NOT NULL;
