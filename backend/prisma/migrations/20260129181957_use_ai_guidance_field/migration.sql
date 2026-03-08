/*
  Warnings:

  - You are about to drop the column `guidanceTasks` on the `university_strategies` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "university_strategies" DROP COLUMN "guidanceTasks",
ADD COLUMN     "aiGuidance" JSONB;
