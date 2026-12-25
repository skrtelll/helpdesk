ALTER TABLE public.users DROP CONSTRAINT users_role_check;
ALTER TABLE public.users ADD CONSTRAINT ck_users_role
    CHECK (role IN ('USER', 'SUPPORT', 'ADMIN', 'ANALYST'));
