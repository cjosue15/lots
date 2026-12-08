import { formatDay } from '../../../shared/peru-date';
import type { DoseUnit } from './lot.model';

type Person = { id: string; displayName: string };

/** One filling of a greenhouse cylinder for «Fertilización» (PLAN §15). */
export interface Mix {
  id: string;
  greenhouseId: string;
  /** 1 to the greenhouse's cylinders. */
  cylinder: number;
  date: string;
  waterLiters: number;
  /** Kilos of each product, in the order entered. */
  products: { productId: string; product: string; unit: DoseUnit; kilos: number }[];
  notes: string | null;
  user: Person;
  appliedLiters: number;
  /** What can still be applied: 0 once used up, discarded or voided. */
  remainingLiters: number;
  /** Applications in force: while there are any it can't be edited or voided. */
  applications: number;
  discarded: { at: string; user: Person | null } | null;
  voided: { at: string; reason: string; user: Person | null } | null;
  canEdit: boolean;
  canDiscard: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GreenhouseRef {
  id: string;
  name: string;
  /** How many cylinders it has. */
  cylinders: number;
}

/** A greenhouse's cylinders screen. */
export interface GreenhouseCylinders {
  /** False while «Fertilización» is off in Plantilla. */
  enabled: boolean;
  greenhouse: GreenhouseRef;
  /** 1 to `greenhouse.cylinders`; `mix` null when it is empty. */
  cylinders: { number: number; mix: Mix | null }[];
  /** Used up, discarded, voided or refilled fillings, newest first. */
  previous: Mix[];
  /** Active lots with an active cycle: those an application can water. */
  lots: { id: string; number: number; cycleId: string; startDate: string }[];
}

export interface MixDetail extends Mix {
  greenhouse: GreenhouseRef;
}

export interface MixInput {
  /** Only when filling; it must be empty. */
  cylinder: number;
  date?: string;
  waterLiters: number;
  products: { productId: string; kilos: number }[];
  notes?: string;
}

export type UpdateMix = Partial<Omit<MixInput, 'notes' | 'cylinder'>> & { notes?: string | null };

/** Still has liters to apply. */
export function isOpen(mix: Mix): boolean {
  return mix.remainingLiters > 0;
}

/** "Cilindro 3, llenado el 3 dic": how the lists name a filling. */
export function mixName(mix: Pick<Mix, 'cylinder' | 'date'>): string {
  return `Cilindro ${mix.cylinder}, llenado el ${formatDay(mix.date)}`;
}

/** "1.000 L" */
export function formatLiters(liters: number): string {
  return `${liters.toLocaleString('es-PE', { maximumFractionDigits: 2 })} L`;
}

/** "20 kg × 5 productos" or "Nitrato 20 kg" for one. */
export function mixSummary(mix: Pick<Mix, 'products'>): string {
  const [first] = mix.products;
  if (mix.products.length === 1) return `${first.product} ${formatKilos(first.kilos)}`;
  const kilos = new Set(mix.products.map((p) => p.kilos));
  return kilos.size === 1
    ? `${formatKilos(first.kilos)} × ${mix.products.length} productos`
    : `${mix.products.length} productos`;
}

export function formatKilos(kilos: number): string {
  return `${kilos.toLocaleString('es-PE', { maximumFractionDigits: 3 })} kg`;
}

/** Why a mix with nothing left is closed. */
export function closedReason(mix: Mix): string {
  if (mix.voided) return 'Anulado';
  if (mix.discarded) return 'Resto descartado';
  if (mix.remainingLiters > 0) return 'Se volvió a llenar';
  return 'Usado completo';
}

/** A «Fertilización» of a greenhouse: liters from its cylinders for some lots (PLAN §15). */
export interface MixApplication {
  id: string;
  greenhouseId: string;
  date: string;
  /** All its cylinders together, for all its lots: not split among them. */
  liters: number;
  cylinders: { mixId: string; cylinder: number; liters: number }[];
  /** Its lots, each with the log it put in the lot's timeline. */
  lots: { id: string; number: number; logId: string }[];
  notes: string | null;
  user: Person;
  voided: { at: string; reason: string; user: Person | null } | null;
  canEdit: boolean;
  canRestore: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MixApplicationInput {
  date?: string;
  lotIds: string[];
  /** Liters taken from each cylinder used. */
  cylinders: { mixId: string; liters: number }[];
  notes?: string;
}

export type UpdateMixApplication = Partial<Omit<MixApplicationInput, 'notes'>> & {
  notes?: string | null;
};

/** What an application took, as its logs and history show it. */
export interface ApplicationTotals {
  liters: number;
  cylinders: { cylinder: number; liters: number }[];
  lots: number[];
}

/** "1, 2 y 4" */
export function joinNumbers(numbers: number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b).map(String);
  return sorted.length < 2
    ? (sorted[0] ?? '')
    : `${sorted.slice(0, -1).join(', ')} y ${sorted.at(-1)}`;
}

/** "300 L entre los lotes 1, 2 y 4", or "300 L en el lote 2" for one. */
export function describeApplication(app: Pick<ApplicationTotals, 'liters' | 'lots'>): string {
  const liters = formatLiters(app.liters);
  return app.lots.length === 1
    ? `${liters} en el lote ${app.lots[0]}`
    : `${liters} entre los lotes ${joinNumbers(app.lots)}`;
}

/**
 * "Cil. 1: 200 L, Cil. 3: 100 L". Two fillings of the same cylinder (one used
 * up, then the new one) count as one cylinder.
 */
export function describeCylinders(cylinders: ApplicationTotals['cylinders']): string {
  const byCylinder = new Map<number, number>();
  for (const c of cylinders) {
    byCylinder.set(c.cylinder, (byCylinder.get(c.cylinder) ?? 0) + c.liters);
  }
  return [...byCylinder]
    .sort(([a], [b]) => a - b)
    .map(
      ([cylinder, liters]) => `Cil. ${cylinder}: ${formatLiters(Math.round(liters * 100) / 100)}`,
    )
    .join(', ');
}

/** Liters taken by an application, from the dipstick: what it had minus the level now. */
export function litersFromLevel(before: number, level: number | null): number {
  if (level === null || Number.isNaN(level)) return 0;
  return Math.round((before - level) * 100) / 100;
}
