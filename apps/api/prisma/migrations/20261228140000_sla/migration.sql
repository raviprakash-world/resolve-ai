-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "sla_policy" JSONB;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN "first_response_at" TIMESTAMPTZ,
ADD COLUMN "response_due_at" TIMESTAMPTZ,
ADD COLUMN "resolution_target" INTEGER,
ADD COLUMN "resolution_due_at" TIMESTAMPTZ,
ADD COLUMN "clock_used" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "clock_since" TIMESTAMPTZ,
ADD COLUMN "due_at" TIMESTAMPTZ,
ADD COLUMN "sla_check_at" TIMESTAMPTZ;

-- CreateIndex
CREATE INDEX "tickets_organization_id_due_at_idx" ON "tickets"("organization_id", "due_at");

-- ---------------------------------------------------------------------------
-- Everything below is written by hand.
-- ---------------------------------------------------------------------------

-- Existing tickets get no deadlines, but it is known when they were first answered.
UPDATE tickets t SET first_response_at = (
  SELECT min(at) FROM (
    SELECT min(c.created_at) AS at FROM ticket_comments c
      WHERE c.ticket_id = t.id AND NOT c.is_internal
    UNION ALL
    SELECT min(m.created_at) FROM chat_messages m
      JOIN conversations v ON v.id = m.conversation_id
      WHERE v.ticket_id = t.id AND m.role = 'agent'
    UNION ALL
    SELECT t.resolved_at
  ) answers
);

-- Each alert once per ticket, however often the job runs.
CREATE UNIQUE INDEX ticket_activities_alert_key ON ticket_activities (ticket_id, type)
  WHERE type IN ('response_warning', 'response_missed', 'resolution_warning', 'resolution_missed');

CREATE INDEX tickets_sla_check_idx ON tickets (sla_check_at)
  WHERE sla_check_at IS NOT NULL AND deleted_at IS NULL;

-- The job cannot know which organizations have something due, and row-level security hides them.
-- This function runs as the owner of the tables, and tells IDs only.
CREATE FUNCTION due_sla_checks(at timestamptz, up_to int)
  RETURNS TABLE (organization_id uuid, ticket_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT t.organization_id, t.id FROM tickets t
    WHERE t.sla_check_at <= at AND t.deleted_at IS NULL
    ORDER BY t.sla_check_at LIMIT up_to
  $$;
REVOKE ALL ON FUNCTION due_sla_checks FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_sla_checks TO resolveai_app;
