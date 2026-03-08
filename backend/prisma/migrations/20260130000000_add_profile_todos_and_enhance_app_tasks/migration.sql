-- CreateTable
CREATE TABLE "profile_todos" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "isAiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_todos_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "application_tasks" ADD COLUMN "description" TEXT;
ALTER TABLE "application_tasks" ADD COLUMN "isAiGenerated" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "profile_todos_userId_idx" ON "profile_todos"("userId");

-- AddForeignKey
ALTER TABLE "profile_todos" ADD CONSTRAINT "profile_todos_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
