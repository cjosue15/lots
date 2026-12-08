import { z } from 'zod';
import { ApplicationMethod, DetailType, DoseUnit } from '../generated/prisma/client.js';
import { daySchema, optionalText } from '../common/schemas.js';

/**
 * Extra fields per action detail type (PLAN §8). All optional but SPRAY's
 * sprayer: otherwise only the data type is checked. Unknown keys are dropped.
 * APPLICATION, IRRIGATION_MIX and SPRAY keep their products in `products` (ActionLogProduct), not here.
 */
export const detailSchemas = {
  [DetailType.NONE]: z.object({}),
  [DetailType.APPLICATION]: z.object({}),
  [DetailType.IRRIGATION]: z.object({
    humidity: optionalText(100),
  }),
  [DetailType.IRRIGATION_MIX]: z.object({}),
  [DetailType.SPRAY]: z.object({
    /** What it was sprayed with, for the whole log: backpack or motor sprayer. Required. */
    sprayer: z.enum(['BACKPACK', 'MOTOR'], { error: 'Elige el tipo de aplicación: mochila o motor' }),
  }),
  [DetailType.PEST_CHECK]: z.object({
    result: optionalText(500),
    chemicalApplied: z.boolean().optional(),
  }),
  [DetailType.FERTILIZER_EVAL]: z.object({
    result: z.enum(['WORKED', 'CHANGE']).optional(),
  }),
  // The mix and its liters go in their own columns (ActionLog.mixId, mixLiters), not here.
  [DetailType.MIX_APPLICATION]: z.object({}),
} satisfies Record<DetailType, z.ZodType>;

const detailsInput = z.record(z.string(), z.unknown()).nullable().optional();

/** One product of an APPLICATION, IRRIGATION_MIX or SPRAY log, picked from the catalog (PLAN §14). */
export const productSchema = z
  .object({
    productId: z.uuid('Elige el producto'),
    /** Total used in the lot, in `doseUnit`. */
    dose: z.number().positive('La cantidad debe ser mayor que 0').max(1_000_000).optional(),
    doseUnit: z.enum(DoseUnit).optional(),
    method: z.enum(ApplicationMethod).optional(),
  })
  .refine((p) => p.dose === undefined || p.doseUnit !== undefined, {
    message: 'Elige la unidad de la cantidad',
    path: ['doseUnit'],
  })
  // A unit without an amount means nothing.
  .transform((p) => ({
    productId: p.productId,
    dose: p.dose ?? null,
    doseUnit: p.dose === undefined ? null : (p.doseUnit ?? null),
    method: p.method ?? null,
  }));
export type ProductInput = z.output<typeof productSchema>;

/**
 * How far the action got (PLAN §8, "Avance"), cumulative: 1 to 100. 100 is
 * stored as `null`, like logs from before the field: the action is finished.
 */
export const progressSchema = z
  .number()
  .int('El avance es un número entero')
  .min(1, 'El avance va de 1 a 100')
  .max(100, 'El avance va de 1 a 100')
  .nullable()
  .transform((value) => (value === null || value === 100 ? null : value));

/** Only for APPLICATION, IRRIGATION_MIX and SPRAY actions. On update, `[]` removes every product. */
const productsInput = z.array(productSchema).max(20, 'Hasta 20 productos por registro').optional();

/** Only for MIX_APPLICATION («Fertilización», PLAN §15): one of the cycle's mixes. */
const mixIdInput = z.uuid('Elige el preparado').optional();
/** Liters of the mix applied that day. */
const mixLitersInput = z
  .number()
  .positive('Los litros aplicados deben ser mayores que 0')
  .max(1_000_000)
  .optional();

export const createActionLogSchema = z
  .object({
    /** Template action. Leave it out for "Otra acción". */
    actionId: z.uuid().optional(),
    /** Only for "Otra acción". */
    name: optionalText(120),
    /** Only for "Otra acción" (optional). */
    phaseId: z.uuid().optional(),
    /** Defaults to today (Peru). */
    date: daySchema.optional(),
    details: detailsInput,
    products: productsInput,
    mixId: mixIdInput,
    mixLiters: mixLitersInput,
    /** Leave it out (or 100) when the action was finished. */
    progress: progressSchema.optional(),
    notes: optionalText(1000),
  })
  .refine((body) => body.actionId || body.name, {
    message: 'Elige una acción o escribe el nombre de la otra acción',
    path: ['name'],
  });
export type CreateActionLog = z.infer<typeof createActionLogSchema>;

/** `null` clears notes or the phase of an "Otra acción". */
export const updateActionLogSchema = z.object({
  name: optionalText(120),
  phaseId: z.uuid().nullable().optional(),
  date: daySchema.optional(),
  details: detailsInput,
  products: productsInput,
  mixId: mixIdInput,
  mixLiters: mixLitersInput,
  /** `null` or 100: finished. */
  progress: progressSchema.optional(),
  notes: optionalText(1000).nullable(),
});
export type UpdateActionLog = z.infer<typeof updateActionLogSchema>;

/** Voiding needs a reason so the history explains the correction. */
export const voidActionLogSchema = z.object({
  reason: z.string().trim().min(1, 'Escribe el motivo').max(500),
});
export type VoidActionLog = z.infer<typeof voidActionLogSchema>;
