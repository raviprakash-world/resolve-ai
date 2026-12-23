-- AlterTable: null stands for the customer.
ALTER TABLE "tickets" ALTER COLUMN "created_by_id" DROP NOT NULL;
ALTER TABLE "ticket_activities" ALTER COLUMN "actor_id" DROP NOT NULL;

-- AlterTable: both are off, so nothing becomes public by itself.
ALTER TABLE "organizations" ADD COLUMN "chat_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "knowledge_documents" ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "ticket_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "follow_ups" TEXT[],
    "needs_person" BOOLEAN NOT NULL DEFAULT false,
    "helpful" BOOLEAN,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversations_organization_id_id_key" ON "conversations"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_organization_id_token_hash_key" ON "conversations"("organization_id", "token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_organization_id_ticket_id_key" ON "conversations"("organization_id", "ticket_id");

-- CreateIndex
CREATE INDEX "chat_messages_organization_id_conversation_id_created_at_idx" ON "chat_messages"("organization_id", "conversation_id", "created_at");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_ticket_id_fkey" FOREIGN KEY ("organization_id", "ticket_id") REFERENCES "tickets"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_organization_id_conversation_id_fkey" FOREIGN KEY ("organization_id", "conversation_id") REFERENCES "conversations"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Everything below is written by hand.
-- ---------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE ON conversations TO resolveai_app;
-- What was said cannot be changed afterwards, only rated.
GRANT SELECT, INSERT, UPDATE (helpful) ON chat_messages TO resolveai_app;

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON conversations USING (organization_id = (SELECT current_organization_id()));
CREATE POLICY tenant ON chat_messages USING (organization_id = (SELECT current_organization_id()));
