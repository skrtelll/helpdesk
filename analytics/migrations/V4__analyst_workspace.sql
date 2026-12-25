ALTER TABLE analytics.dim_user DROP CONSTRAINT dim_user_role_check;
ALTER TABLE analytics.dim_user ADD CONSTRAINT ck_dim_user_role
    CHECK (role IN ('USER', 'SUPPORT', 'ADMIN', 'ANALYST'));

-- The next successful load backfills existing facts from the source.
ALTER TABLE analytics.fact_tickets ADD COLUMN ticket_number VARCHAR(30);
