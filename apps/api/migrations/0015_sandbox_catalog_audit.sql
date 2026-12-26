ALTER TABLE store_catalog ADD COLUMN sandbox_visibility_actor TEXT;
ALTER TABLE store_catalog ADD COLUMN sandbox_visibility_event TEXT;

CREATE TABLE store_sandbox_catalog_audit (
    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    country_code TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('published', 'paused', 'restored')),
    actor_subject TEXT NOT NULL,
    occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX store_sandbox_catalog_audit_tenant
ON store_sandbox_catalog_audit (tenant_id, event_id);

CREATE TRIGGER store_sandbox_catalog_publish_audit
AFTER INSERT ON store_catalog
WHEN NEW.sandbox_submission_id IS NOT NULL AND NEW.sandbox_visibility_actor IS NOT NULL AND NEW.sandbox_visibility_event IS NOT NULL AND NEW.enabled = 1
BEGIN
    INSERT INTO store_sandbox_catalog_audit (
        tenant_id, merchant_id, submission_id, sku, country_code, action, actor_subject
    ) VALUES (
        NEW.tenant_id, NEW.sandbox_merchant_id, NEW.sandbox_submission_id, NEW.sku,
        NEW.country_code, 'published', NEW.sandbox_visibility_actor
    );
END;

CREATE TRIGGER store_sandbox_catalog_visibility_audit
AFTER UPDATE OF enabled ON store_catalog
WHEN NEW.sandbox_submission_id IS NOT NULL AND NEW.sandbox_visibility_actor IS NOT NULL
    AND NEW.sandbox_visibility_event IS NOT OLD.sandbox_visibility_event
    AND OLD.enabled <> NEW.enabled
BEGIN
    INSERT INTO store_sandbox_catalog_audit (
        tenant_id, merchant_id, submission_id, sku, country_code, action, actor_subject
    ) VALUES (
        NEW.tenant_id, NEW.sandbox_merchant_id, NEW.sandbox_submission_id, NEW.sku,
        NEW.country_code, CASE NEW.enabled WHEN 1 THEN 'restored' ELSE 'paused' END,
        NEW.sandbox_visibility_actor
    );
END;
