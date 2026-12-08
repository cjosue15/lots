import { formatDateTime, formatDay } from '../../../shared/peru-date';
import {
  DETAIL_LABELS,
  describeDetailValue,
  describeMixApplication,
  describeProduct,
} from './details';
import { progressLabel } from './progress';
import type {
  ApplicationProduct,
  ChangedField,
  FieldChange,
  MixSnapshot,
  VoidSnapshot,
} from './lot.model';

export const FIELD_LABELS: Record<ChangedField, string> = {
  name: 'Acción',
  phase: 'Fase',
  date: 'Fecha',
  details: 'Detalles',
  products: 'Productos',
  mix: 'Aplicación',
  progress: 'Avance',
  notes: 'Notas',
  voided: 'Estado',
};

/** Readable value of one side of a change; empty values get a placeholder. */
export function describeChangeValue(field: ChangedField, value: unknown): string {
  if (field === 'progress') return progressLabel(typeof value === 'number' ? value : null);
  if (isEmpty(value)) {
    return field === 'phase' ? 'Sin fase' : 'Vacío';
  }
  if (field === 'date' && typeof value === 'string') return formatDay(value);
  if (field === 'mix') return describeMixApplication(value as MixSnapshot).join(' · ');
  return String(value);
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

export interface ChangeLine {
  label: string;
  before: string;
  after: string;
  /** The field had no value before (shown without strikethrough). */
  wasEmpty: boolean;
}

/**
 * One line per changed field. Details are compared key by key, so editing the
 * dose shows only "Dosis", not every detail of the log.
 */
export function describeChange(fields: FieldChange[]): ChangeLine[] {
  return fields.flatMap(({ field, before, after }) => {
    if (field === 'details') return describeDetailsChange(before, after);
    if (field === 'products') return [describeProductsChange(before, after)];
    if (field === 'voided') return [describeVoidChange(before, after)];
    return [
      {
        label: FIELD_LABELS[field],
        before: describeChangeValue(field, before),
        after: describeChangeValue(field, after),
        wasEmpty: field !== 'progress' && isEmpty(before),
      },
    ];
  });
}

/** A restore: "Anulado por Ana, 27 nov 10:00 · Motivo: …" → "Restaurado". */
function describeVoidChange(before: unknown, after: unknown): ChangeLine {
  const describe = (value: unknown) => {
    if (isEmpty(value)) return 'Restaurado';
    const { at, reason, user } = value as VoidSnapshot;
    return `Anulado por ${user ?? 'usuario eliminado'}, ${formatDateTime(at)} · Motivo: ${reason}`;
  };
  return {
    label: FIELD_LABELS.voided,
    before: describe(before),
    after: describe(after),
    wasEmpty: false,
  };
}

/** The whole list on each side: "Bayfolan: 250 ml; Urea". */
function describeProductsChange(before: unknown, after: unknown): ChangeLine {
  const list = (value: unknown) =>
    Array.isArray(value) && value.length
      ? (value as ApplicationProduct[]).map(describeProduct).join('; ')
      : null;
  const from = list(before);
  return {
    label: FIELD_LABELS.products,
    before: from ?? 'Vacío',
    after: list(after) ?? 'Vacío',
    wasEmpty: from === null,
  };
}

function describeDetailsChange(before: unknown, after: unknown): ChangeLine[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = (after ?? {}) as Record<string, unknown>;
  const lines: ChangeLine[] = [];
  for (const [key, label] of Object.entries(DETAIL_LABELS)) {
    const from = describeDetailValue(key, a);
    const to = describeDetailValue(key, b);
    if (from === to) continue;
    lines.push({ label, before: from ?? 'Vacío', after: to ?? 'Vacío', wasEmpty: from === null });
  }
  return lines;
}
