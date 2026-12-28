-- Public discovery is opt-in, separate from checkout and sandbox listings.
ALTER TABLE store_catalog_submissions ADD COLUMN public_consent INTEGER NOT NULL DEFAULT 0 CHECK(public_consent IN (0,1));
ALTER TABLE store_catalog_submissions ADD COLUMN public_visible INTEGER NOT NULL DEFAULT 0 CHECK(public_visible IN (0,1));
ALTER TABLE store_catalog_submissions ADD COLUMN public_id TEXT;
ALTER TABLE store_catalog_submissions ADD COLUMN public_revision INTEGER NOT NULL DEFAULT 0 CHECK(public_revision >= 0);
ALTER TABLE store_catalog_submissions ADD COLUMN public_actor TEXT;
CREATE UNIQUE INDEX store_public_catalog_identity ON store_catalog_submissions(tenant_id,public_id) WHERE public_id IS NOT NULL;
CREATE INDEX store_public_catalog_discovery ON store_catalog_submissions(tenant_id,country_code,public_visible,public_id);
CREATE TABLE store_public_catalog_events (
 tenant_id TEXT NOT NULL, merchant_id TEXT NOT NULL, submission_id TEXT NOT NULL,
 revision INTEGER NOT NULL, consent INTEGER NOT NULL, visible INTEGER NOT NULL,
 actor_subject TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,merchant_id,submission_id,revision)
) STRICT;
CREATE TRIGGER store_public_catalog_record_event
AFTER UPDATE OF public_revision ON store_catalog_submissions
WHEN OLD.public_revision <> NEW.public_revision
BEGIN
 INSERT INTO store_public_catalog_events(tenant_id,merchant_id,submission_id,revision,consent,visible,actor_subject)
 VALUES(NEW.tenant_id,NEW.merchant_id,NEW.submission_id,NEW.public_revision,NEW.public_consent,NEW.public_visible,NEW.public_actor);
END;
CREATE TRIGGER store_public_catalog_suspend
AFTER INSERT ON store_merchant_access_history WHEN NEW.active=0
BEGIN
 UPDATE store_catalog_submissions
 SET public_visible=0,public_revision=public_revision+1,public_actor=NEW.actor_subject
 WHERE tenant_id=NEW.tenant_id AND merchant_id=NEW.merchant_id AND public_visible=1;
END;
