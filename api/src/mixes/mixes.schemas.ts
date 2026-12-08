import { z } from 'zod';
import { daySchema, optionalText } from '../common/schemas.js';

/** One product of a mix: kilos taken from the lot's greenhouse (PLAN §15). */
const mixProductSchema = z.object({
  productId: z.uuid('Elige el producto'),
  kilos: z.number().positive('Los kilos deben ser mayores que 0').max(100_000),
});

const productsInput = z
  .array(mixProductSchema)
  .min(1, 'Agrega al menos un producto')
  .max(20, 'Hasta 20 productos por preparado')
  .refine(
    (products) =>
      new Set(products.map((p) => p.productId)).size === products.length,
    {
      message: 'Cada producto va una sola vez',
    },
  );

const waterLiters = z
  .number()
  .positive('Los litros de agua deben ser mayores que 0')
  .max(1_000_000);

export const createMixSchema = z.object({
  /** Defaults to today (Peru). */
  date: daySchema.optional(),
  waterLiters,
  products: productsInput,
  notes: optionalText(1000),
});
export type CreateMix = z.infer<typeof createMixSchema>;

/** Only while it has no applications in force. `null` clears the notes. */
export const updateMixSchema = z.object({
  date: daySchema.optional(),
  waterLiters: waterLiters.optional(),
  products: productsInput.optional(),
  notes: optionalText(1000).nullable(),
});
export type UpdateMix = z.infer<typeof updateMixSchema>;

export const voidMixSchema = z.object({
  reason: z.string().trim().min(1, 'Escribe el motivo').max(500),
});
export type VoidMix = z.infer<typeof voidMixSchema>;
