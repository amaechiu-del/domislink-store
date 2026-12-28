CREATE TABLE store_reseller_fee_policies (
 tenant_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 agent_bps INTEGER NOT NULL CHECK(agent_bps BETWEEN 0 AND 10000),
 platform_bps INTEGER NOT NULL CHECK(platform_bps BETWEEN 0 AND 10000),
 configured_by TEXT NOT NULL,
 PRIMARY KEY(tenant_id,version),
 CHECK(agent_bps+platform_bps<=10000)
) STRICT;
CREATE TRIGGER store_fee_policy_no_update BEFORE UPDATE ON store_reseller_fee_policies BEGIN SELECT RAISE(ABORT,'immutable policy'); END;
CREATE TRIGGER store_fee_policy_no_delete BEFORE DELETE ON store_reseller_fee_policies BEGIN SELECT RAISE(ABORT,'immutable policy'); END;
ALTER TABLE central_pay_orders ADD COLUMN reseller_policy_version INTEGER;
CREATE TRIGGER store_order_reseller_policy_immutable BEFORE UPDATE OF reseller_policy_version ON central_pay_orders
 WHEN OLD.reseller_policy_version IS NOT NEW.reseller_policy_version BEGIN SELECT RAISE(ABORT,'immutable policy snapshot'); END;
CREATE TABLE store_reseller_allocations (
 tenant_id TEXT NOT NULL, order_id TEXT NOT NULL, agent_subject TEXT NOT NULL, merchant_id TEXT NOT NULL,
 policy_version INTEGER NOT NULL, currency TEXT NOT NULL, gross_minor INTEGER NOT NULL,
 merchant_minor INTEGER NOT NULL CHECK(merchant_minor>=0), agent_minor INTEGER NOT NULL CHECK(agent_minor>=0),
 platform_minor INTEGER NOT NULL CHECK(platform_minor>=0),
 PRIMARY KEY(tenant_id,order_id),
 CHECK(gross_minor=merchant_minor+agent_minor+platform_minor),
 FOREIGN KEY(tenant_id,order_id) REFERENCES store_verified_purchases(tenant_id,order_id)
) STRICT;
CREATE TRIGGER store_reseller_allocation_no_update BEFORE UPDATE ON store_reseller_allocations BEGIN SELECT RAISE(ABORT,'immutable allocation'); END;
CREATE TRIGGER store_reseller_allocation_no_delete BEFORE DELETE ON store_reseller_allocations BEGIN SELECT RAISE(ABORT,'immutable allocation'); END;
-- Split arithmetic into quotient and remainder, avoiding overflow from multiplying the full gross.
CREATE TRIGGER store_allocate_verified_reseller AFTER INSERT ON store_verified_purchases
 WHEN NEW.refunded_at IS NULL
 BEGIN
 INSERT INTO store_reseller_allocations
 SELECT o.tenant_id,o.order_id,o.reseller_subject,o.sandbox_merchant_id,p.version,NEW.currency,NEW.amount_minor,
 NEW.amount_minor-((NEW.amount_minor/10000)*p.agent_bps+(NEW.amount_minor%10000)*p.agent_bps/10000)
                 -((NEW.amount_minor/10000)*p.platform_bps+(NEW.amount_minor%10000)*p.platform_bps/10000),
 (NEW.amount_minor/10000)*p.agent_bps+(NEW.amount_minor%10000)*p.agent_bps/10000,
 (NEW.amount_minor/10000)*p.platform_bps+(NEW.amount_minor%10000)*p.platform_bps/10000
 FROM central_pay_orders o
 JOIN store_sandbox_checkout_sessions s USING(tenant_id,order_id)
 JOIN store_reseller_fee_policies p ON p.tenant_id=o.tenant_id AND p.version=o.reseller_policy_version
 WHERE o.tenant_id=NEW.tenant_id AND o.order_id=NEW.order_id AND o.central_intent_id=NEW.intent_id
 AND o.sku=NEW.sku AND o.amount_minor=NEW.amount_minor AND o.currency=NEW.currency
 AND o.reseller_subject IS NOT NULL AND o.sandbox_merchant_id IS NOT NULL;
 END;
