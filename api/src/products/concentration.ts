/**
 * How an ingredient's concentration is written on the label (PLAN §14).
 * Kept as written: g/L ↔ % p/v and g/kg ↔ % p/p (and ml/L ↔ % v/v) are exact
 * equivalents, but going between p/v and p/p needs the product's density,
 * which is not recorded. A plain "%" says nothing about its basis.
 */
import type { ConcentrationUnit } from '../generated/prisma/client.js';

export const CONCENTRATION_UNITS = [
  'PERCENT',
  'PERCENT_WW',
  'PERCENT_WV',
  'PERCENT_VV',
  'G_L',
  'G_KG',
  'ML_L',
] as const satisfies readonly ConcentrationUnit[];

/** Highest value each unit takes. A dense liquid can go past 1000 g/L. */
export const CONCENTRATION_MAX: Record<ConcentrationUnit, number> = {
  PERCENT: 100,
  PERCENT_WW: 100,
  PERCENT_WV: 100,
  PERCENT_VV: 100,
  G_L: 2000,
  G_KG: 1000,
  ML_L: 1000,
};

export const CONCENTRATION_SYMBOLS: Record<ConcentrationUnit, string> = {
  PERCENT: '%',
  PERCENT_WW: '% p/p',
  PERCENT_WV: '% p/v',
  PERCENT_VV: '% v/v',
  G_L: 'g/L',
  G_KG: 'g/kg',
  ML_L: 'ml/L',
};

/** What follows the number, lowercase and without spaces → its unit. */
const SUFFIXES: Record<string, ConcentrationUnit> = {
  '': 'PERCENT',
  '%': 'PERCENT',
  '%p/p': 'PERCENT_WW',
  '%w/w': 'PERCENT_WW',
  'p/p': 'PERCENT_WW',
  '%p/v': 'PERCENT_WV',
  '%w/v': 'PERCENT_WV',
  'p/v': 'PERCENT_WV',
  '%v/v': 'PERCENT_VV',
  'v/v': 'PERCENT_VV',
  'g/l': 'G_L',
  'gr/l': 'G_L',
  'g/kg': 'G_KG',
  'gr/kg': 'G_KG',
  'ml/l': 'ML_L',
};

export type ParsedConcentration =
  | { ok: true; value: number; unit: ConcentrationUnit }
  | { ok: false; message: string };

/**
 * "50", "50%", "11,5 %", "50% p/v", "500 g/L", "20 g/kg", "10 ml/L". A bare
 * number is a plain percent.
 */
export function parseConcentration(text: string): ParsedConcentration {
  const match = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(text.trim());
  const unit = match ? SUFFIXES[match[2].toLowerCase().replace(/\s+/g, '')] : undefined;
  if (!match || !unit) {
    return {
      ok: false,
      message: `la concentración "${text.trim()}" no se entiende (usa %, % p/p, % p/v, % v/v, g/L, g/kg o ml/L)`,
    };
  }
  const value = Number(match[1].replace(',', '.'));
  const max = CONCENTRATION_MAX[unit];
  if (!(value > 0) || value > max) {
    return {
      ok: false,
      message: `la concentración en ${CONCENTRATION_SYMBOLS[unit]} debe ser mayor que 0 y hasta ${max}`,
    };
  }
  return { ok: true, value, unit };
}
