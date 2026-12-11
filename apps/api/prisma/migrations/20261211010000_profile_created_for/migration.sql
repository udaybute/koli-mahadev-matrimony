-- CreateEnum
CREATE TYPE "profile_created_for" AS ENUM ('SELF', 'SON', 'DAUGHTER', 'BROTHER', 'SISTER', 'OTHER_FAMILY');

-- AlterTable: profiles are only ever created by signup, so the table is empty when this runs.
ALTER TABLE "profile" ADD COLUMN "created_for" "profile_created_for" NOT NULL;
