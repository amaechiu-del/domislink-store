-- Existing listings retain their prices, visibility, entitlements and identifiers.
ALTER TABLE store_catalog_drafts ADD COLUMN category TEXT NOT NULL DEFAULT 'uncategorized';
ALTER TABLE store_catalog_drafts ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE store_catalog_submissions ADD COLUMN category TEXT NOT NULL DEFAULT 'uncategorized';
ALTER TABLE store_catalog_submissions ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE store_catalog ADD COLUMN category TEXT NOT NULL DEFAULT 'uncategorized';
ALTER TABLE store_catalog ADD COLUMN description TEXT NOT NULL DEFAULT '';
CREATE INDEX store_catalog_category_discovery
  ON store_catalog(tenant_id,country_code,category,enabled,sku);
