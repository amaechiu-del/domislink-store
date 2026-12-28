CREATE TABLE store_reseller_storefronts (
 tenant_id TEXT NOT NULL,
 agent_subject TEXT NOT NULL,
 slug TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected','suspended')),
 decided_by TEXT,
 PRIMARY KEY (tenant_id, agent_subject),
 UNIQUE (tenant_id, slug)
);
