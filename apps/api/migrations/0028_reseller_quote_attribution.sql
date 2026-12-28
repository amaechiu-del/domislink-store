ALTER TABLE central_pay_orders ADD COLUMN reseller_subject TEXT;
ALTER TABLE central_pay_orders ADD COLUMN reseller_slug TEXT;
CREATE INDEX store_reseller_orders ON central_pay_orders(tenant_id,reseller_subject,country_code,currency)
 WHERE reseller_subject IS NOT NULL;
CREATE TRIGGER store_order_reseller_immutable BEFORE UPDATE OF reseller_subject,reseller_slug ON central_pay_orders
 WHEN OLD.reseller_subject IS NOT NEW.reseller_subject OR OLD.reseller_slug IS NOT NEW.reseller_slug
 BEGIN SELECT RAISE(ABORT,'immutable reseller attribution'); END;
