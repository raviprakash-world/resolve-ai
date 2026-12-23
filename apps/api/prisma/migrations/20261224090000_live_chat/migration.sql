-- AlterTable
ALTER TABLE "conversations" ADD COLUMN "agent_id" UUID,
ADD COLUMN "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "waiting_since" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN "author_id" UUID;

-- Existing chats keep their real time.
UPDATE "conversations" c SET "last_message_at" = coalesce(
  (SELECT max(m."created_at") FROM "chat_messages" m
    WHERE m."organization_id" = c."organization_id" AND m."conversation_id" = c."id"),
  c."created_at");

-- CreateIndex
CREATE INDEX "conversations_organization_id_last_message_at_idx" ON "conversations"("organization_id", "last_message_at");

-- CreateIndex
CREATE INDEX "conversations_organization_id_agent_id_idx" ON "conversations"("organization_id", "agent_id");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_agent_id_fkey" FOREIGN KEY ("organization_id", "agent_id") REFERENCES "organization_members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_organization_id_author_id_fkey" FOREIGN KEY ("organization_id", "author_id") REFERENCES "organization_members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
