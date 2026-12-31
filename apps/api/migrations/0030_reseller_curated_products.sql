ALTER TABLE store_reseller_storefronts ADD COLUMN curated_public_ids TEXT
 CHECK(curated_public_ids IS NULL OR (json_valid(curated_public_ids) AND json_type(curated_public_ids)='array' AND json_array_length(curated_public_ids) BETWEEN 1 AND 20));
ALTER TABLE store_reseller_storefronts ADD COLUMN curation_revision INTEGER NOT NULL DEFAULT 0 CHECK(curation_revision>=0);
