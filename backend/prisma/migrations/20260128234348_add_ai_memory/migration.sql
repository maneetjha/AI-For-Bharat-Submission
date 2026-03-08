-- CreateTable
CREATE TABLE "ai_memory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "condensedProfile" TEXT NOT NULL,
    "currentStage" TEXT NOT NULL,
    "shortlistedUnis" TEXT[],
    "lockedUnis" TEXT[],
    "keyPreferences" JSONB,
    "lastUpdated" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_memory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_memory_userId_key" ON "ai_memory"("userId");

-- AddForeignKey
ALTER TABLE "ai_memory" ADD CONSTRAINT "ai_memory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
