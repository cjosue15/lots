-- AlterEnum
ALTER TYPE "DetailType" ADD VALUE 'MIX_APPLICATION';

-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'MIX';

-- AlterTable
ALTER TABLE "ActionLog" ADD COLUMN     "mixId" TEXT,
ADD COLUMN     "mixLiters" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "ProductCategory" ADD COLUMN     "forMixes" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "mixProductId" TEXT;

-- CreateTable
CREATE TABLE "Mix" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "waterLiters" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "discardedAt" TIMESTAMP(3),
    "discardedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "Mix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixProduct" (
    "id" TEXT NOT NULL,
    "mixId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "kilos" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "MixProduct_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Mix_cycleId_date_idx" ON "Mix"("cycleId", "date");

-- CreateIndex
CREATE INDEX "MixProduct_mixId_idx" ON "MixProduct"("mixId");

-- CreateIndex
CREATE INDEX "MixProduct_productId_idx" ON "MixProduct"("productId");

-- CreateIndex
CREATE INDEX "ActionLog_mixId_idx" ON "ActionLog"("mixId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_mixProductId_key" ON "StockMovement"("mixProductId");

-- AddForeignKey
ALTER TABLE "ActionLog" ADD CONSTRAINT "ActionLog_mixId_fkey" FOREIGN KEY ("mixId") REFERENCES "Mix"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_mixProductId_fkey" FOREIGN KEY ("mixProductId") REFERENCES "MixProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mix" ADD CONSTRAINT "Mix_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "Cycle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mix" ADD CONSTRAINT "Mix_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mix" ADD CONSTRAINT "Mix_discardedById_fkey" FOREIGN KEY ("discardedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mix" ADD CONSTRAINT "Mix_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixProduct" ADD CONSTRAINT "MixProduct_mixId_fkey" FOREIGN KEY ("mixId") REFERENCES "Mix"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixProduct" ADD CONSTRAINT "MixProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

