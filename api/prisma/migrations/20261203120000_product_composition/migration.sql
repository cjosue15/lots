-- A product has one or more active ingredients, each with its own
-- concentration, and one or more categories (PLAN §14). The category moves
-- from the ingredient to the product. Existing data is carried over: each
-- product keeps its main ingredient and concentration, and takes the category
-- its ingredient had.

-- CreateTable
CREATE TABLE "ProductIngredient" (
    "productId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "concentration" DOUBLE PRECISION,
    "order" INTEGER NOT NULL,

    CONSTRAINT "ProductIngredient_pkey" PRIMARY KEY ("productId","ingredientId")
);

-- CreateTable
CREATE TABLE "ProductCategoryLink" (
    "productId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "ProductCategoryLink_pkey" PRIMARY KEY ("productId","categoryId")
);

-- Carry over the main ingredient with its concentration.
INSERT INTO "ProductIngredient" ("productId", "ingredientId", "concentration", "order")
SELECT "id", "ingredientId", "concentration", 0
FROM "Product";

-- Carry over the ingredient's category to its products.
INSERT INTO "ProductCategoryLink" ("productId", "categoryId")
SELECT p."id", i."categoryId"
FROM "Product" p
JOIN "ActiveIngredient" i ON i."id" = p."ingredientId";

-- DropForeignKey
ALTER TABLE "ActiveIngredient" DROP CONSTRAINT "ActiveIngredient_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "Product" DROP CONSTRAINT "Product_ingredientId_fkey";

-- AlterTable
ALTER TABLE "ActiveIngredient" DROP COLUMN "categoryId";

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "concentration",
DROP COLUMN "ingredientId";

-- CreateIndex
CREATE INDEX "ProductIngredient_ingredientId_idx" ON "ProductIngredient"("ingredientId");

-- CreateIndex
CREATE INDEX "ProductCategoryLink_categoryId_idx" ON "ProductCategoryLink"("categoryId");

-- AddForeignKey
ALTER TABLE "ProductIngredient" ADD CONSTRAINT "ProductIngredient_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductIngredient" ADD CONSTRAINT "ProductIngredient_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ActiveIngredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategoryLink" ADD CONSTRAINT "ProductCategoryLink_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategoryLink" ADD CONSTRAINT "ProductCategoryLink_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ProductCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
