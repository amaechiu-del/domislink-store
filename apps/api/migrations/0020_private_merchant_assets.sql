CREATE TABLE store_merchant_assets (
  tenant_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  object_etag TEXT NOT NULL,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by TEXT,
  reviewed_at TEXT,
  PRIMARY KEY(tenant_id,merchant_id,submission_id),
  CHECK((reviewed_by IS NULL AND reviewed_at IS NULL) OR
    (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_by<>uploaded_by))
) STRICT;
