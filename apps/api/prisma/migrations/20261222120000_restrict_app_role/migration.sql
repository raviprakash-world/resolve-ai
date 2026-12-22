-- The API's role gets nothing by default: each migration grants what the API needs, table by table.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM resolveai_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM resolveai_app;

-- Volumes created before this migration gave the role write access to the migration history.
-- The table does not exist in the temporary database that `prisma migrate dev` uses.
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON public._prisma_migrations FROM resolveai_app;
  END IF;
END $$;
