CREATE TABLE store_merchant_asset_revisions (
  tenant_id TEXT NOT NULL, merchant_id TEXT NOT NULL, submission_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 1000000),
  object_key TEXT NOT NULL UNIQUE, object_etag TEXT NOT NULL, filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
  uploaded_by TEXT NOT NULL, uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decision TEXT NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','approved','rejected')),
  reviewed_by TEXT, reviewed_at TEXT,
  PRIMARY KEY(tenant_id,merchant_id,submission_id,revision),
  CHECK((decision='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR
    (decision IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_by<>uploaded_by))
) STRICT;
INSERT INTO store_merchant_asset_revisions
SELECT tenant_id,merchant_id,submission_id,1,object_key,object_etag,filename,size_bytes,uploaded_by,uploaded_at,
  CASE WHEN reviewed_at IS NOT NULL THEN 'approved' ELSE 'pending' END,reviewed_by,reviewed_at
FROM store_merchant_assets;
CREATE UNIQUE INDEX store_merchant_asset_pending ON store_merchant_asset_revisions(tenant_id,merchant_id,submission_id)
WHERE decision='pending';
ALTER TABLE central_pay_orders ADD COLUMN sandbox_asset_revision INTEGER;
-- Preserve the original asset table as a rollback/history source. New code never writes that table.
