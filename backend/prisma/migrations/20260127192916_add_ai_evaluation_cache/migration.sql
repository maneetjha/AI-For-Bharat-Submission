-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "aiEvaluationCache" JSONB,
ADD COLUMN     "aiEvaluationDate" TIMESTAMP(3),
ADD COLUMN     "profileHash" TEXT;
