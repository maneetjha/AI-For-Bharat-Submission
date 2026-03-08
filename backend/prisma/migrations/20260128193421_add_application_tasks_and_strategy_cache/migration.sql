-- CreateTable
CREATE TABLE "application_tasks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "deadlineHint" TEXT,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "university_strategies" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "university_strategies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_tasks_userId_universityId_idx" ON "application_tasks"("userId", "universityId");

-- CreateIndex
CREATE UNIQUE INDEX "application_tasks_userId_universityId_title_key" ON "application_tasks"("userId", "universityId", "title");

-- CreateIndex
CREATE INDEX "university_strategies_userId_universityId_idx" ON "university_strategies"("userId", "universityId");

-- CreateIndex
CREATE UNIQUE INDEX "university_strategies_userId_universityId_key" ON "university_strategies"("userId", "universityId");

-- AddForeignKey
ALTER TABLE "application_tasks" ADD CONSTRAINT "application_tasks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "university_strategies" ADD CONSTRAINT "university_strategies_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
