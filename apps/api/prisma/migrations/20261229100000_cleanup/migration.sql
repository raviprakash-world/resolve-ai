-- The cleanup job works across organizations, and row-level security hides their rows from it.
-- The age is fixed here, so the API's role cannot use this to delete anything newer.
CREATE FUNCTION delete_old_notifications() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ DELETE FROM notifications WHERE created_at < now() - interval '90 days' $$;
REVOKE ALL ON FUNCTION delete_old_notifications FROM PUBLIC;
GRANT EXECUTE ON FUNCTION delete_old_notifications TO resolveai_app;
