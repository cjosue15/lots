import type { DoseUnit } from './lot.model';

/**
 * How a concentration is written on the label. PERCENT is a plain "%" with
 * no basis; g/L ↔ % p/v, g/kg ↔ % p/p and ml/L ↔ % v/v are exact equivalents.
 */
export type ConcentrationUnit =
  'PERCENT' | 'PERCENT_WW' | 'PERCENT_WV' | 'PERCENT_VV' | 'G_L' | 'G_KG' | 'ML_L';

export const CONCENTRATION_SYMBOLS: Record<ConcentrationUnit, string> = {
  PERCENT: '%',
  PERCENT_WW: '% p/p',
  PERCENT_WV: '% p/v',
  PERCENT_VV: '% v/v',
  G_L: 'g/L',
  G_KG: 'g/kg',
  ML_L: 'ml/L',
};

/** Highest value of each unit (a dense liquid can go past 1000 g/L). */
export const CONCENTRATION_MAX: Record<ConcentrationUnit, number> = {
  PERCENT: 100,
  PERCENT_WW: 100,
  PERCENT_WV: 100,
  PERCENT_VV: 100,
  G_L: 2000,
  G_KG: 1000,
  ML_L: 1000,
};

/** The exact equivalent in the other unit of the same basis: ÷ 10 or × 10. */
const EQUIVALENTS: Partial<Record<ConcentrationUnit, [ConcentrationUnit, number]>> = {
  G_L: ['PERCENT_WV', 0.1],
  PERCENT_WV: ['G_L', 10],
  G_KG: ['PERCENT_WW', 0.1],
  PERCENT_WW: ['G_KG', 10],
  ML_L: ['PERCENT_VV', 0.1],
  PERCENT_VV: ['ML_L', 10],
};

/** One active ingredient of a product, with its concentration as written on the label. */
export interface ProductIngredient {
  id: string;
  name: string;
  concentration: number | null;
  /** Set whenever concentration is. */
  concentrationUnit: ConcentrationUnit | null;
}

/** A catalog product as the application form shows it (no prices). */
export interface CatalogProduct {
  id: string;
  name: string;
  /** L, KG or G. */
  unit: DoseUnit;
  /** Its composition, in order: the field asks for an ingredient. */
  ingredients: ProductIngredient[];
  brand: string | null;
  /** By name. */
  categories: { id: string; name: string }[];
  /** In the greenhouse of the lot being logged. */
  stock: number;
}

function formatNumber(value: number): string {
  return value.toLocaleString('es-PE', { maximumFractionDigits: 4 });
}

/** "500 g/L (50 % p/v)", "11,5 %": the equivalent only where it is exact. */
export function formatConcentration(value: number, unit: ConcentrationUnit): string {
  const text = `${formatNumber(value)} ${CONCENTRATION_SYMBOLS[unit]}`;
  const equivalent = EQUIVALENTS[unit];
  if (!equivalent) return text;
  const [other, factor] = equivalent;
  return `${text} (${formatNumber(value * factor)} ${CONCENTRATION_SYMBOLS[other]})`;
}

/** "Fluopyram 500 g/L (50 % p/v) · Zinc 11,5 %"; an ingredient without concentration goes alone. */
export function compositionLabel(
  ingredients: readonly {
    name: string;
    concentration: number | null;
    concentrationUnit: ConcentrationUnit | null;
  }[],
): string {
  return ingredients
    .map(({ name, concentration, concentrationUnit }) =>
      concentration === null
        ? name
        : `${name} ${formatConcentration(concentration, concentrationUnit ?? 'PERCENT')}`,
    )
    .join(' · ');
}
