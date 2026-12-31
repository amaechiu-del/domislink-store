CREATE TABLE store_buyer_preferences (
  tenant_id TEXT NOT NULL, buyer_subject TEXT NOT NULL,
  locale TEXT, currency TEXT,
  PRIMARY KEY(tenant_id,buyer_subject),
  FOREIGN KEY(tenant_id,buyer_subject) REFERENCES store_buyer_memberships(tenant_id,buyer_subject)
) STRICT;
