ALTER TABLE central_pay_orders ADD COLUMN sandbox_submission_id TEXT;

UPDATE central_pay_orders AS orders
SET sandbox_submission_id = (
    SELECT catalog.sandbox_submission_id FROM store_catalog AS catalog
    WHERE catalog.tenant_id = orders.tenant_id AND catalog.sku = orders.sku
      AND catalog.country_code = orders.country_code AND catalog.product_id = orders.product_id
      AND catalog.sandbox_submission_id IS NOT NULL
)
WHERE EXISTS (
    SELECT 1 FROM store_catalog AS catalog
    WHERE catalog.tenant_id = orders.tenant_id AND catalog.sku = orders.sku
      AND catalog.country_code = orders.country_code AND catalog.product_id = orders.product_id
      AND catalog.sandbox_submission_id IS NOT NULL
);
