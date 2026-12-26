CREATE TABLE store_catalog_reviewers (
    tenant_id TEXT NOT NULL,
    buyer_subject TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    PRIMARY KEY (tenant_id, buyer_subject)
) STRICT;

ALTER TABLE store_catalog_submissions ADD COLUMN decision TEXT CHECK (decision IN ('approved', 'rejected'));
ALTER TABLE store_catalog_submissions ADD COLUMN reviewer_subject TEXT;
ALTER TABLE store_catalog_submissions ADD COLUMN reviewed_at TEXT;

DROP INDEX store_catalog_submissions_active_draft;
CREATE UNIQUE INDEX store_catalog_submissions_active_draft
ON store_catalog_submissions (tenant_id, merchant_id, country_code, sku)
WHERE withdrawn_at IS NULL AND decision IS NOT 'rejected';

CREATE INDEX store_catalog_review_queue
ON store_catalog_submissions (tenant_id, submission_id, merchant_id)
WHERE withdrawn_at IS NULL AND decision IS NULL;
