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
