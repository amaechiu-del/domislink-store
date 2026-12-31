CREATE TABLE store_saved_products (
  tenant_id TEXT NOT NULL, buyer_subject TEXT NOT NULL,
  country_code TEXT NOT NULL CHECK(country_code GLOB '[A-Z][A-Z]'),
  sku TEXT NOT NULL, saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(tenant_id,buyer_subject,country_code,sku),
  FOREIGN KEY(tenant_id,buyer_subject) REFERENCES store_buyer_memberships(tenant_id,buyer_subject)
) STRICT;
