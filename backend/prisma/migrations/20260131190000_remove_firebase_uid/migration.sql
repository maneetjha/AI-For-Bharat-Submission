-- DropIndex
DROP INDEX IF EXISTS "users_firebaseUid_key";

-- AlterTable
ALTER TABLE "users" DROP COLUMN IF EXISTS "firebaseUid";
