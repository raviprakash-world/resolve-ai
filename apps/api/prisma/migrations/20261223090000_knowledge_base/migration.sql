-- CreateEnum
CREATE TYPE "document_status" AS ENUM ('processing', 'ready', 'failed');

-- CreateTable
CREATE TABLE "knowledge_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "document_status" NOT NULL DEFAULT 'processing',
    "error" TEXT,
    "embedding_model" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "heading" TEXT,
    "page" INTEGER,
    "embedding" vector(768) NOT NULL,

    CONSTRAINT "document_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_documents_organization_id_id_key" ON "knowledge_documents"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_documents_organization_id_name_key" ON "knowledge_documents"("organization_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "document_chunks_organization_id_document_id_position_key" ON "document_chunks"("organization_id", "document_id", "position");

-- AddForeignKey
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_organization_id_document_id_fkey" FOREIGN KEY ("organization_id", "document_id") REFERENCES "knowledge_documents"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Everything below is written by hand.
-- ---------------------------------------------------------------------------

INSERT INTO permissions (key) VALUES ('knowledge:read'), ('knowledge:manage');
INSERT INTO "_PermissionToRole" ("A", "B")
  SELECT p.key, r.key FROM permissions p CROSS JOIN roles r
  WHERE p.key LIKE 'knowledge:%'
  EXCEPT
  VALUES ('knowledge:manage', 'support_agent');

GRANT SELECT, INSERT, UPDATE, DELETE ON knowledge_documents TO resolveai_app;
GRANT SELECT, INSERT, DELETE ON document_chunks TO resolveai_app;

ALTER TABLE knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON knowledge_documents USING (organization_id = (SELECT current_organization_id()));
CREATE POLICY tenant ON document_chunks USING (organization_id = (SELECT current_organization_id()));
