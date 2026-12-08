import { z } from 'zod';
import { daySchema, optionalText } from '../common/schemas.js';

/** One product of a mix: kilos taken from the greenhouse's stock (PLAN §15). */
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
  /** 1 to the greenhouse's cylinders; it must be empty. */
  cylinder: z.number().int().positive('Elige el cilindro'),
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

/** Lots watered by a «Fertilización»: each must have an active cycle. */
const lotIdsInput = z
  .array(z.uuid('Elige los lotes'))
  .min(1, 'Elige al menos un lote')
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Cada lote va una sola vez',
  });

/**
 * Liters taken from each cylinder used. The form works them out from the
 * dipstick: the balance before minus the level after.
 */
const cylindersInput = z
  .array(
    z.object({
      mixId: z.uuid('Elige el cilindro'),
      liters: z
        .number()
        .positive('Los litros usados deben ser mayores que 0')
        .max(1_000_000),
    }),
  )
  .min(1, 'Usa al menos un cilindro')
  .max(50)
  .refine(
    (cylinders) =>
      new Set(cylinders.map((c) => c.mixId)).size === cylinders.length,
    { message: 'Cada cilindro va una sola vez' },
  );

export const createMixApplicationSchema = z.object({
  /** Defaults to today (Peru). */
  date: daySchema.optional(),
  lotIds: lotIdsInput,
  cylinders: cylindersInput,
  notes: optionalText(1000),
});
export type CreateMixApplication = z.infer<typeof createMixApplicationSchema>;

/** `cylinders` and `lotIds` replace the old ones. `null` clears the notes. */
export const updateMixApplicationSchema = z.object({
  date: daySchema.optional(),
  lotIds: lotIdsInput.optional(),
  cylinders: cylindersInput.optional(),
  notes: optionalText(1000).nullable(),
});
export type UpdateMixApplication = z.infer<typeof updateMixApplicationSchema>;
