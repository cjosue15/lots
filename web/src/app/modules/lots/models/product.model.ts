import type { DoseUnit } from './lot.model';

/** A catalog product as the application form shows it (no prices). */
export interface CatalogProduct {
  id: string;
  name: string;
  /** L, KG or G. */
  unit: DoseUnit;
  /** Main active ingredient: what the field asks for. */
  ingredient: { id: string; name: string };
  /** Percent of the main ingredient. */
  concentration: number | null;
  brand: string | null;
  /** The ingredient's. */
  category: { id: string; name: string };
  /** In the greenhouse of the lot being logged. */
  stock: number;
}

/** "50 %" */
export function formatConcentration(concentration: number): string {
  return `${concentration.toLocaleString('es-PE', { maximumFractionDigits: 2 })} %`;
}

/** "Magnesio 50 %", or just the ingredient when there is no concentration. */
export function ingredientLabel(product: {
  ingredient: { name: string } | string;
  concentration: number | null;
}): string {
  const name =
    typeof product.ingredient === 'string' ? product.ingredient : product.ingredient.name;
  return product.concentration === null
    ? name
    : `${name} ${formatConcentration(product.concentration)}`;
}
