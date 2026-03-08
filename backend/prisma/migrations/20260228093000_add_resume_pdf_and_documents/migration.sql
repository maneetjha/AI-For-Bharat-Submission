-- AlterTable
ALTER TABLE "application_resumes" ADD COLUMN "pdfViewUrl" TEXT;

-- CreateTable
CREATE TABLE "application_documents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT,
    "docType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "application_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_documents_userId_universityId_createdAt_idx" ON "application_documents"("userId", "universityId", "createdAt");

-- AddForeignKey
ALTER TABLE "application_documents" ADD CONSTRAINT "application_documents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
