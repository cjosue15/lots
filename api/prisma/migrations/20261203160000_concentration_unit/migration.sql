-- A concentration keeps the unit it is written in on the label (PLAN §14).
-- Existing ones were plain percents with no basis.

-- CreateEnum
CREATE TYPE "ConcentrationUnit" AS ENUM ('PERCENT', 'PERCENT_WW', 'PERCENT_WV', 'PERCENT_VV', 'G_L', 'G_KG', 'ML_L');

-- AlterTable
ALTER TABLE "ProductIngredient" ADD COLUMN     "concentrationUnit" "ConcentrationUnit";

-- Carry over: every recorded concentration was a plain percent.
UPDATE "ProductIngredient" SET "concentrationUnit" = 'PERCENT' WHERE "concentration" IS NOT NULL;
