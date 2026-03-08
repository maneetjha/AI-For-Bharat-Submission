-- AlterTable
ALTER TABLE "locked_universities" ADD COLUMN     "universityName" TEXT;

-- AlterTable
ALTER TABLE "shortlisted_universities" ADD COLUMN     "recommendationId" TEXT,
ADD COLUMN     "universityName" TEXT;

-- CreateTable
CREATE TABLE "university_recommendations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "universityName" TEXT NOT NULL,
    "country" TEXT,
    "category" TEXT NOT NULL,
    "fitScore" INTEGER NOT NULL,
    "whyItFits" TEXT NOT NULL,
    "risks" TEXT[],
    "acceptanceChance" TEXT NOT NULL,
    "costLevel" TEXT NOT NULL,
    "costAnalysis" TEXT,
    "tuition" DOUBLE PRECISION,
    "livingCost" DOUBLE PRECISION,
    "currency" TEXT,
    "nextSteps" TEXT,
    "chatMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "university_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "university_recommendations_userId_category_idx" ON "university_recommendations"("userId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "university_recommendations_userId_universityId_key" ON "university_recommendations"("userId", "universityId");

-- AddForeignKey
ALTER TABLE "shortlisted_universities" ADD CONSTRAINT "shortlisted_universities_recommendationId_fkey" FOREIGN KEY ("recommendationId") REFERENCES "university_recommendations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "university_recommendations" ADD CONSTRAINT "university_recommendations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
