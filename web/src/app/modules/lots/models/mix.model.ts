import { formatDay } from '../../../shared/peru-date';
import type { DoseUnit, LotRef } from './lot.model';

type Person = { id: string; displayName: string };

/** A mix for «Fertilización» (PLAN §15): products in water, applied by parts. */
export interface Mix {
  id: string;
  cycleId: string;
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

export interface CycleMixes {
  /** False while «Fertilización» is off in Plantilla: the section stays hidden. */
  enabled: boolean;
  /** Newest first, voided and discarded included. */
  mixes: Mix[];
}

export interface MixDetail extends Mix {
  lot: LotRef;
  cycle: {
    id: string;
    number: number;
    status: 'ACTIVE' | 'CLOSED';
    startDate: string;
    endDate: string | null;
  };
}

export interface MixInput {
  date?: string;
  waterLiters: number;
  products: { productId: string; kilos: number }[];
  notes?: string;
}

export type UpdateMix = Partial<Omit<MixInput, 'notes'>> & { notes?: string | null };

/** Still has liters to apply. */
export function isOpen(mix: Mix): boolean {
  return mix.remainingLiters > 0;
}

/** "Preparado del 3 dic": how the form and the lists name a mix. */
export function mixName(mix: Pick<Mix, 'date'>): string {
  return `Preparado del ${formatDay(mix.date)}`;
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
  return 'Aplicado completo';
}
