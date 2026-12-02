import { z } from 'zod';
import { daySchema, optionalText } from '../common/schemas.js';
import { STOCK_UNITS } from './units.js';

/** Cost report range (both days optional, inclusive). */
export const costQuerySchema = z.object({
  from: daySchema.optional(),
  to: daySchema.optional(),
});
export type CostQuery = z.infer<typeof costQuerySchema>;

/** The catalog shows the stock of this lot's greenhouse. */
export const catalogQuerySchema = z.object({ lotId: z.uuid('Falta el lote') });
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

const name = (max: number) =>
  z.string().trim().min(1, 'Escribe un nombre').max(max);
const amount = (message: string) =>
  z.number(message).min(0, message).max(1_000_000);
const unitCost = z
  .number('Escribe el precio por unidad')
  .positive('El precio debe ser mayor que 0')
  .max(1_000_000);

const greenhouseId = z.uuid('Elige un invernadero');

/** Minimum stock per greenhouse; a greenhouse left out keeps its minimum (0 if new). */
const minimumsSchema = z
  .array(
    z.object({
      greenhouseId,
      minStock: amount('El mínimo no puede ser negativo'),
    }),
  )
  .max(50)
  .refine(
    (rows) => new Set(rows.map((row) => row.greenhouseId)).size === rows.length,
    'Cada invernadero va una sola vez',
  );

export const createCategorySchema = z.object({ name: name(60) });
export type CreateCategory = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.object({
  name: name(60).optional(),
  active: z.boolean().optional(),
});
export type UpdateCategory = z.infer<typeof updateCategorySchema>;

/** Its products take its category. */
export const createIngredientSchema = z.object({
  name: name(80),
  categoryId: z.uuid('Elige una categoría'),
});
export type CreateIngredient = z.infer<typeof createIngredientSchema>;

export const updateIngredientSchema = z.object({
  name: name(80).optional(),
  categoryId: z.uuid('Elige una categoría').optional(),
  active: z.boolean().optional(),
});
export type UpdateIngredient = z.infer<typeof updateIngredientSchema>;

/** Percent of the main ingredient; null clears it. */
const concentration = z
  .number('Escribe la concentración')
  .positive('La concentración debe ser mayor que 0')
  .max(100, 'La concentración va hasta 100 %')
  .nullable();
/** Empty clears it. */
const brand = z
  .string()
  .trim()
  .max(80)
  .transform((value) => value || null)
  .nullable();

/** A product starts with no stock: it comes in with its entries (PLAN §14). */
export const createProductSchema = z.object({
  name: name(120),
  ingredientId: z.uuid('Elige el ingrediente activo'),
  concentration: concentration.default(null),
  brand: brand.default(null),
  unit: z.enum(STOCK_UNITS, 'Elige la unidad'),
  minimums: minimumsSchema.default([]),
});
export type CreateProduct = z.infer<typeof createProductSchema>;

/** The unit is fixed once created: the ledger is written in it. */
export const updateProductSchema = z.object({
  name: name(120).optional(),
  ingredientId: z.uuid('Elige el ingrediente activo').optional(),
  concentration: concentration.optional(),
  brand: brand.optional(),
  minimums: minimumsSchema.optional(),
  active: z.boolean().optional(),
});
export type UpdateProduct = z.infer<typeof updateProductSchema>;

export const stockEntrySchema = z.object({
  greenhouseId,
  quantity: z
    .number('Escribe la cantidad')
    .positive('La cantidad debe ser mayor que 0')
    .max(1_000_000),
  /** From the invoice; engineers enter it too, so every entry has a price. */
  unitCost,
  date: daySchema,
});
export type StockEntry = z.infer<typeof stockEntrySchema>;

/** After a physical count in a greenhouse: the counted stock, the difference is stored. */
export const stockAdjustmentSchema = z.object({
  greenhouseId,
  counted: z.number('Escribe el stock contado').min(-1_000_000).max(1_000_000),
  date: daySchema,
  reason: optionalText(300).refine(
    (value) => value !== undefined,
    'Escribe el motivo',
  ),
});
export type StockAdjustment = z.infer<typeof stockAdjustmentSchema>;

/** Moves stock from one greenhouse to another on the same day. */
export const stockTransferSchema = z
  .object({
    fromGreenhouseId: z.uuid('Elige el invernadero de origen'),
    toGreenhouseId: z.uuid('Elige el invernadero de destino'),
    quantity: z
      .number('Escribe la cantidad')
      .positive('La cantidad debe ser mayor que 0')
      .max(1_000_000),
    date: daySchema,
    reason: optionalText(300),
  })
  .refine((body) => body.fromGreenhouseId !== body.toGreenhouseId, {
    message: 'El origen y el destino deben ser distintos',
    path: ['toGreenhouseId'],
  });
export type StockTransfer = z.infer<typeof stockTransferSchema>;
