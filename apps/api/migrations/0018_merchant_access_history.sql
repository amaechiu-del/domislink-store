CREATE TABLE store_merchant_access_history (
  tenant_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  actor_subject TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(tenant_id,merchant_id,revision)
) STRICT;

-- Owner access and sandbox visibility are changed atomically with the audit.
-- Reactivation never republishes listings.
CREATE TRIGGER store_merchant_access_change
AFTER INSERT ON store_merchant_access_history
BEGIN
  UPDATE store_merchant_owners SET active=NEW.active
  WHERE tenant_id=NEW.tenant_id AND merchant_id=NEW.merchant_id;
  UPDATE store_catalog SET enabled=0,
    sandbox_visibility_actor=NEW.actor_subject,
    sandbox_visibility_event=lower(hex(randomblob(16)))
  WHERE tenant_id=NEW.tenant_id AND sandbox_merchant_id=NEW.merchant_id
    AND sandbox_submission_id IS NOT NULL AND enabled=1 AND NEW.active=0;
END;
