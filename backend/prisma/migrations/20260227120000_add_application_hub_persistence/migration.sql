-- CreateTable
CREATE TABLE "application_sop_drafts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "prompt" TEXT NOT NULL DEFAULT '',
    "draft" TEXT NOT NULL DEFAULT '',
    "pdfViewUrl" TEXT,
    "lastSavedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "application_sop_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_resumes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "application_resumes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_checklist_items" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "linkRoute" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "application_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_interview_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "focus" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'started',
    "summary" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "application_interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "application_sop_drafts_userId_universityId_key" ON "application_sop_drafts"("userId", "universityId");
CREATE INDEX "application_sop_drafts_userId_universityId_idx" ON "application_sop_drafts"("userId", "universityId");

-- CreateIndex
CREATE UNIQUE INDEX "application_resumes_userId_universityId_key" ON "application_resumes"("userId", "universityId");
CREATE INDEX "application_resumes_userId_universityId_idx" ON "application_resumes"("userId", "universityId");

-- CreateIndex
CREATE UNIQUE INDEX "application_checklist_items_userId_universityId_itemKey_key" ON "application_checklist_items"("userId", "universityId", "itemKey");
CREATE INDEX "application_checklist_items_userId_universityId_sortOrder_idx" ON "application_checklist_items"("userId", "universityId", "sortOrder");

-- CreateIndex
CREATE INDEX "application_interview_sessions_userId_universityId_startedAt_idx" ON "application_interview_sessions"("userId", "universityId", "startedAt");

-- AddForeignKey
ALTER TABLE "application_sop_drafts" ADD CONSTRAINT "application_sop_drafts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_resumes" ADD CONSTRAINT "application_resumes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_checklist_items" ADD CONSTRAINT "application_checklist_items_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_interview_sessions" ADD CONSTRAINT "application_interview_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
