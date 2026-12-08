import type { ApplicationMethod, DoseUnit, Prisma } from '../generated/prisma/client.js';

/** An applied product as history shows it (by name). */
export interface ProductSnapshot {
  product: string;
  dose: number | null;
  doseUnit: DoseUnit | null;
  method: ApplicationMethod | null;
}

/** How a voided log looked before it was restored (PLAN §9). */
export interface VoidSnapshot {
  at: string;
  reason: string;
  /** Display name of who voided it; null if that user no longer exists. */
  user: string | null;
}

/** The greenhouse application of a «Fertilización» log as history shows it (PLAN §15). */
export interface MixSnapshot {
  /** All its cylinders together. */
  liters: number;
  cylinders: { cylinder: number; liters: number }[];
  lots: number[];
}

/** Snapshot stored in ActionLogChange.before / after. */
export interface LogSnapshot {
  name: string;
  phaseId: string | null;
  date: string;
  details: Prisma.JsonValue;
  /** Missing in changes saved before products had their own table. */
  products?: ProductSnapshot[];
  notes: string | null;
  /** Missing in changes saved before the field: read as null (finished). */
  progress?: number | null;
  /** MIX_APPLICATION: its application's liters, cylinders and lots. */
  mix?: MixSnapshot | null;
  /** Only in a restore: the void it undid (before) and null (after). */
  voided?: VoidSnapshot | null;
}

export type ChangedField =
  | 'name'
  | 'phase'
  | 'date'
  | 'details'
  | 'products'
  | 'mix'
  | 'progress'
  | 'notes'
  | 'voided';

export interface FieldChange {
  field: ChangedField;
  before: Prisma.JsonValue;
  after: Prisma.JsonValue;
}

const FIELDS: ReadonlyArray<[keyof LogSnapshot, ChangedField]> = [
  ['name', 'name'],
  ['phaseId', 'phase'],
  ['date', 'date'],
  ['details', 'details'],
  ['products', 'products'],
  ['mix', 'mix'],
  ['progress', 'progress'],
  ['notes', 'notes'],
  ['voided', 'voided'],
];

/**
 * Fields that differ between two snapshots, in form order. Phase ids are
 * turned into readable labels ("3. Trasplante") so the client only displays.
 */
export function diffSnapshots(
  before: Partial<LogSnapshot>,
  after: Partial<LogSnapshot>,
  phaseLabel: (id: string) => string,
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const [key, field] of FIELDS) {
    const a = (before[key] ?? null) as Prisma.JsonValue;
    const b = (after[key] ?? null) as Prisma.JsonValue;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (field === 'phase') {
      changes.push({
        field,
        before: typeof a === 'string' ? phaseLabel(a) : null,
        after: typeof b === 'string' ? phaseLabel(b) : null,
      });
    } else {
      changes.push({ field, before: a, after: b });
    }
  }
  return changes;
}
