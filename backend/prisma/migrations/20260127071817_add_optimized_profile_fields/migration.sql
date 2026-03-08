/*
  Warnings:

  - You are about to drop the column `budget` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the column `countryPreference` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the column `degreeLevel` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the column `examScores` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the column `field` on the `profiles` table. All the data in the column will be lost.
  - Added the required column `currentDegree` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `educationLevel` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `fundingType` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `graduationYear` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `intendedDegree` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `major` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `sopStatus` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `targetField` to the `profiles` table without a default value. This is not possible if the table is not empty.
  - Added the required column `targetIntakeYear` to the `profiles` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "profiles" DROP COLUMN "budget",
DROP COLUMN "countryPreference",
DROP COLUMN "degreeLevel",
DROP COLUMN "examScores",
DROP COLUMN "field",
ADD COLUMN     "budgetCurrency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "budgetMax" DOUBLE PRECISION,
ADD COLUMN     "budgetMin" DOUBLE PRECISION,
ADD COLUMN     "cgpaScale" TEXT,
ADD COLUMN     "currentDegree" TEXT NOT NULL,
ADD COLUMN     "educationLevel" TEXT NOT NULL,
ADD COLUMN     "englishScore" DOUBLE PRECISION,
ADD COLUMN     "englishStatus" TEXT,
ADD COLUMN     "englishTest" TEXT,
ADD COLUMN     "fundingType" TEXT NOT NULL,
ADD COLUMN     "gmatGre" TEXT,
ADD COLUMN     "gmatGreScore" DOUBLE PRECISION,
ADD COLUMN     "gmatGreStatus" TEXT,
ADD COLUMN     "graduationYear" INTEGER NOT NULL,
ADD COLUMN     "intendedDegree" TEXT NOT NULL,
ADD COLUMN     "lorStatus" TEXT,
ADD COLUMN     "major" TEXT NOT NULL,
ADD COLUMN     "preferredCountries" TEXT[],
ADD COLUMN     "researchExperience" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "resumeStatus" TEXT,
ADD COLUMN     "sopStatus" TEXT NOT NULL,
ADD COLUMN     "targetField" TEXT NOT NULL,
ADD COLUMN     "targetIntakeSeason" TEXT,
ADD COLUMN     "targetIntakeYear" INTEGER NOT NULL,
ADD COLUMN     "workExperience" INTEGER;

-- CreateIndex
CREATE INDEX "profiles_targetField_idx" ON "profiles"("targetField");

-- CreateIndex
CREATE INDEX "profiles_intendedDegree_idx" ON "profiles"("intendedDegree");

-- CreateIndex
CREATE INDEX "profiles_targetIntakeYear_idx" ON "profiles"("targetIntakeYear");

-- CreateIndex
CREATE INDEX "profiles_budgetMin_budgetMax_idx" ON "profiles"("budgetMin", "budgetMax");

-- CreateIndex
CREATE INDEX "profiles_preferredCountries_idx" ON "profiles"("preferredCountries");
