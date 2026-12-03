import { z } from 'zod';
import { daySchema, optionalText } from '../common/schemas.js';
import {
  CONCENTRATION_MAX,
  CONCENTRATION_SYMBOLS,
  CONCENTRATION_UNITS,
} from './concentration.js';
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

export const createIngredientSchema = z.object({ name: name(80) });
export type CreateIngredient = z.infer<typeof createIngredientSchema>;

export const updateIngredientSchema = z.object({
  name: name(80).optional(),
  active: z.boolean().optional(),
});
export type UpdateIngredient = z.infer<typeof updateIngredientSchema>;

/**
 * One ingredient with its concentration as written on the label, in its
 * unit; both null when not recorded. The ceiling depends on the unit.
 */
const ingredientRow = z
  .object({
    ingredientId: z.uuid('Elige el ingrediente activo'),
    concentration: z
      .number('Escribe la concentración')
      .positive('La concentración debe ser mayor que 0')
      .nullable()
      .default(null),
    concentrationUnit: z
      .enum(CONCENTRATION_UNITS, 'Elige la unidad de la concentración')
      .nullable()
      .default(null),
  })
  .transform((row) =>
    row.concentration === null ? { ...row, concentrationUnit: null } : row,
  )
  .superRefine((row, ctx) => {
    if (row.concentration === null) return;
    if (row.concentrationUnit === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Elige la unidad de la concentración',
        path: ['concentrationUnit'],
      });
      return;
    }
    const max = CONCENTRATION_MAX[row.concentrationUnit];
    if (row.concentration > max) {
      ctx.addIssue({
        code: 'custom',
        message: `La concentración en ${CONCENTRATION_SYMBOLS[row.concentrationUnit]} va hasta ${max}`,
        path: ['concentration'],
      });
    }
  });

/** The product's composition, in order: at least one, each ingredient once. */
const ingredientsSchema = z
  .array(ingredientRow)
  .min(1, 'Elige al menos un ingrediente activo')
  .max(20)
  .refine(
    (rows) => new Set(rows.map((row) => row.ingredientId)).size === rows.length,
    'Cada ingrediente activo va una sola vez',
  );

/** At least one, each once. */
const categoryIdsSchema = z
  .array(z.uuid('Elige una categoría'))
  .min(1, 'Elige al menos una categoría')
  .max(20)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Cada categoría va una sola vez',
  );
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
  ingredients: ingredientsSchema,
  categoryIds: categoryIdsSchema,
  brand: brand.default(null),
  unit: z.enum(STOCK_UNITS, 'Elige la unidad'),
  minimums: minimumsSchema.default([]),
});
export type CreateProduct = z.infer<typeof createProductSchema>;

/**
 * The unit is fixed once created: the ledger is written in it. Ingredients
 * and categories, when sent, replace the current ones.
 */
export const updateProductSchema = z.object({
  name: name(120).optional(),
  ingredients: ingredientsSchema.optional(),
  categoryIds: categoryIdsSchema.optional(),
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
