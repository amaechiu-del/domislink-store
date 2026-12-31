CREATE TABLE store_buyer_memberships (
    tenant_id TEXT NOT NULL,
    buyer_subject TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    PRIMARY KEY (tenant_id, buyer_subject)
) STRICT;
