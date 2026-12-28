CREATE TABLE store_merchant_applications (
    tenant_id TEXT NOT NULL,
    application_id TEXT NOT NULL,
    applicant_subject TEXT NOT NULL,
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
    country_code TEXT NOT NULL CHECK (country_code GLOB '[A-Z][A-Z]'),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewer_subject TEXT,
    reviewed_at TEXT,
    PRIMARY KEY (tenant_id, application_id),
    CHECK ((status='pending' AND reviewer_subject IS NULL AND reviewed_at IS NULL) OR
           (status IN ('approved','rejected') AND reviewer_subject IS NOT NULL AND reviewed_at IS NOT NULL AND reviewer_subject <> applicant_subject))
) STRICT;

CREATE UNIQUE INDEX store_merchant_application_open
ON store_merchant_applications (tenant_id, applicant_subject)
WHERE status IN ('pending','approved');

CREATE INDEX store_merchant_application_queue
ON store_merchant_applications (tenant_id, status, application_id);

-- Approval creates the merchant ownership grant in the same SQLite statement.
-- A conflicting existing owner grant causes the entire approval to fail.
CREATE TRIGGER store_merchant_application_approve
AFTER UPDATE OF status ON store_merchant_applications
WHEN OLD.status='pending' AND NEW.status='approved'
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM store_merchant_owners
    WHERE tenant_id=NEW.tenant_id AND merchant_id=NEW.application_id)
    THEN RAISE(ABORT,'merchant_id_collision') END;
  INSERT INTO store_merchant_owners (tenant_id, merchant_id, buyer_subject, active)
  VALUES (NEW.tenant_id, NEW.application_id, NEW.applicant_subject, 1);
END;
