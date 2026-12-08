-- PLAN §15: mixes move from one lot's cycle to a greenhouse cylinder, and an
-- application covers several lots. The first version only ran in preview, so
-- its data is dropped instead of migrated: the MIX_APPLICATION logs (with
-- their change history) and the mixes, whose MIX stock movements go with
-- their products (ON DELETE CASCADE).
DELETE FROM "ActionLogChange" WHERE "actionLogId" IN (SELECT "id" FROM "ActionLog" WHERE "mixId" IS NOT NULL OR "actionId" IN (SELECT "id" FROM "Action" WHERE "detailType" = 'MIX_APPLICATION'));
DELETE FROM "ActionLog" WHERE "mixId" IS NOT NULL OR "actionId" IN (SELECT "id" FROM "Action" WHERE "detailType" = 'MIX_APPLICATION');
DELETE FROM "Mix";

-- DropForeignKey
ALTER TABLE "ActionLog" DROP CONSTRAINT "ActionLog_mixId_fkey";

-- DropForeignKey
ALTER TABLE "Mix" DROP CONSTRAINT "Mix_cycleId_fkey";

-- DropIndex
DROP INDEX "ActionLog_mixId_idx";

-- DropIndex
DROP INDEX "Mix_cycleId_date_idx";

-- AlterTable
ALTER TABLE "Greenhouse" ADD COLUMN     "cylinders" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ActionLog" DROP COLUMN "mixId",
DROP COLUMN "mixLiters",
ADD COLUMN     "mixApplicationId" TEXT;

-- AlterTable
ALTER TABLE "Mix" DROP COLUMN "cycleId",
ADD COLUMN     "cylinder" INTEGER NOT NULL,
ADD COLUMN     "greenhouseId" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "MixApplication" (
    "id" TEXT NOT NULL,
    "greenhouseId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "MixApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixApplicationCylinder" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "mixId" TEXT NOT NULL,
    "liters" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "MixApplicationCylinder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MixApplication_greenhouseId_date_idx" ON "MixApplication"("greenhouseId", "date");

-- CreateIndex
CREATE INDEX "MixApplicationCylinder_mixId_idx" ON "MixApplicationCylinder"("mixId");

-- CreateIndex
CREATE UNIQUE INDEX "MixApplicationCylinder_applicationId_mixId_key" ON "MixApplicationCylinder"("applicationId", "mixId");

-- CreateIndex
CREATE INDEX "ActionLog_mixApplicationId_idx" ON "ActionLog"("mixApplicationId");

-- CreateIndex
CREATE INDEX "Mix_greenhouseId_cylinder_date_idx" ON "Mix"("greenhouseId", "cylinder", "date");

-- AddForeignKey
ALTER TABLE "ActionLog" ADD CONSTRAINT "ActionLog_mixApplicationId_fkey" FOREIGN KEY ("mixApplicationId") REFERENCES "MixApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mix" ADD CONSTRAINT "Mix_greenhouseId_fkey" FOREIGN KEY ("greenhouseId") REFERENCES "Greenhouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixApplication" ADD CONSTRAINT "MixApplication_greenhouseId_fkey" FOREIGN KEY ("greenhouseId") REFERENCES "Greenhouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixApplication" ADD CONSTRAINT "MixApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixApplication" ADD CONSTRAINT "MixApplication_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixApplicationCylinder" ADD CONSTRAINT "MixApplicationCylinder_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "MixApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixApplicationCylinder" ADD CONSTRAINT "MixApplicationCylinder_mixId_fkey" FOREIGN KEY ("mixId") REFERENCES "Mix"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Cylinders of each greenhouse.
UPDATE "Greenhouse" SET "cylinders" = 9 WHERE "name" = 'Bungalows';
UPDATE "Greenhouse" SET "cylinders" = 4 WHERE "name" = 'El Dorado';
UPDATE "Greenhouse" SET "cylinders" = 4 WHERE "name" = 'Carmen Alto';
