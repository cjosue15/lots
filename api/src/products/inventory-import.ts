/**
 * Initial inventory for go-live (PLAN §14, "Puesta en marcha"): parses and
 * checks the counted table before the production seed writes anything. Pure
 * functions; `prisma/seed-inventory.ts` does the reading and the writing.
 *
 * A product can have several active ingredients and categories: its cells
 * list them ("Nitrógeno, Fósforo, Potasio"), and the concentration cell has
 * one per ingredient, in the same order ("11%; 8%; 6%"), each in the unit of
 * its label: "50%", "50% p/v", "500 g/L", "20 g/kg"…
 */
import type { ConcentrationUnit } from '../generated/prisma/client.js';
import { parseConcentration } from './concentration.js';
import { type StockUnit } from './units.js';

/** One active ingredient of a product, with its concentration (null when not given). */
export interface InventoryIngredient {
  name: string;
  concentration: number | null;
  /** Set whenever concentration is; a bare "%" is PERCENT, with no basis. */
  concentrationUnit: ConcentrationUnit | null;
}

/** One counted product in one greenhouse. */
export interface InventoryRow {
  /** Line in the file (the header is line 1), for error messages. */
  line: number;
  greenhouse: string;
  product: string;
  /** Its composition, in the order written; at least one. */
  ingredients: InventoryIngredient[];
  /** At least one. */
  categories: string[];
  brand: string | null;
  unit: StockUnit;
  quantity: number;
  unitCost: number;
  minStock: number;
}

/** What the database already has, by name. */
export interface InventoryContext {
  greenhouses: string[];
  categories: string[];
  ingredients: string[];
  /** Existing products: their unit, ingredients and categories must match the table's. */
  products: {
    name: string;
    unit: StockUnit;
    ingredients: string[];
    categories: string[];
  }[];
  /**
   * Products that already have movements in a greenhouse: their stock there
   * changes with entries or adjustments, never with another initial count.
   */
  stocked?: { product: string; greenhouse: string }[];
}

/**
 * On failure, `rows` still has the rows that could be read, so the database
 * checks can run on them and every problem is reported in one go.
 */
export type ParseResult =
  | { ok: true; rows: InventoryRow[] }
  | { ok: false; errors: string[]; rows: InventoryRow[] };

const COLUMNS = {
  greenhouse: 'invernadero',
  product: 'producto',
  ingredient: 'ingrediente activo',
  category: 'categoria',
  concentration: 'concentracion',
  brand: 'marca',
  unit: 'unidad',
  quantity: 'cantidad',
  unitCost: 'costo unitario',
  minStock: 'stock minimo',
} as const;

/** Their cells may be empty, and the columns themselves may be left out. */
const OPTIONAL = new Set<keyof typeof COLUMNS>(['concentration', 'brand']);

const EXPECTED =
  'Invernadero, Producto, Ingrediente activo, Categoría, Concentración, Marca, Unidad, Cantidad, Costo unitario, Stock mínimo';

const UNITS: Record<string, StockUnit> = {
  L: 'L',
  LT: 'L',
  KG: 'KG',
  G: 'G',
  GR: 'G',
};

/**
 * Splits CSV text into records. Commas or semicolons (whichever the header
 * uses, as Excel exports either), double-quoted fields with `""` escapes, and
 * blank lines skipped. Each record keeps its line number.
 */
export function parseCsv(text: string): { line: number; fields: string[] }[] {
  const content = text.replace(/^﻿/, '');
  const header = content.slice(0, content.search(/\r?\n|$/));
  const delimiter =
    (header.match(/;/g)?.length ?? 0) > (header.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';

  const records: { line: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let start = 1;

  const endRecord = () => {
    fields.push(field);
    if (fields.some((f) => f.trim() !== ''))
      records.push({ line: start, fields });
    fields = [];
    field = '';
  };

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (quoted) {
      if (char === '"' && content[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        if (char === '\n') line++;
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      fields.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && content[i + 1] === '\n') i++;
      endRecord();
      line++;
      start = line;
    } else {
      field += char;
    }
  }
  endRecord();
  return records;
}

/**
 * Turns the CSV into rows and checks everything that does not need the
 * database: columns, units, numbers, concentrations that don't pair with the
 * ingredients, repeated rows, products whose ingredients, concentrations,
 * categories, brand or unit differ between rows, and names spelled two ways.
 * Every problem is reported at once.
 */
export function parseInventory(text: string): ParseResult {
  const [header, ...records] = parseCsv(text);
  if (!header)
    return { ok: false, errors: ['El archivo está vacío'], rows: [] };

  const names = header.fields.map(normalize);
  const index = {} as Record<keyof typeof COLUMNS, number>;
  const missing: string[] = [];
  for (const [key, column] of Object.entries(COLUMNS) as [
    keyof typeof COLUMNS,
    string,
  ][]) {
    index[key] = names.indexOf(column);
    if (index[key] === -1 && !OPTIONAL.has(key)) missing.push(column);
  }
  if (missing.length) {
    return {
      ok: false,
      errors: [
        `Faltan columnas: ${missing.join(', ')}. Se esperan: ${EXPECTED} (concentración y marca pueden ir vacías)`,
      ],
      rows: [],
    };
  }
  if (!records.length)
    return { ok: false, errors: ['La tabla no tiene filas'], rows: [] };

  const errors: string[] = [];
  const rows: InventoryRow[] = [];
  for (const { line, fields } of records) {
    const cell = (key: keyof typeof COLUMNS) =>
      (fields[index[key]] ?? '').trim();
    const rowErrors: string[] = [];
    const required = (key: keyof typeof COLUMNS, label: string) => {
      const value = cell(key);
      if (!value) rowErrors.push(`falta ${label}`);
      return value;
    };

    const greenhouse = required('greenhouse', 'el invernadero');
    const product = required('product', 'el producto');
    const ingredientCell = required('ingredient', 'el ingrediente activo');
    const ingredientNames = splitList(ingredientCell);
    if (ingredientCell && !ingredientNames.length) {
      rowErrors.push('falta el ingrediente activo');
    }
    const categoryCell = required('category', 'la categoría');
    const categories = splitList(categoryCell);
    if (categoryCell && !categories.length)
      rowErrors.push('falta la categoría');
    if (hasRepeated(ingredientNames)) {
      rowErrors.push('un ingrediente activo está repetido');
    }
    if (hasRepeated(categories)) {
      rowErrors.push('una categoría está repetida');
    }
    const concentrations = parseConcentrations(
      cell('concentration'),
      ingredientNames.length,
    );
    if (typeof concentrations === 'string') rowErrors.push(concentrations);
    const brand = cell('brand') || null;
    const unitText = required('unit', 'la unidad');
    const unit = UNITS[unitText.toUpperCase()];
    if (unitText && !unit)
      rowErrors.push(`unidad "${unitText}" no válida (usa L, KG o G)`);

    const quantity = parseNumber(cell('quantity'));
    if (quantity === null || quantity < 0) {
      rowErrors.push('la cantidad debe ser un número de 0 o más');
    }
    const unitCost = parseNumber(cell('unitCost'));
    if (unitCost === null || unitCost <= 0) {
      rowErrors.push('el costo unitario debe ser un número mayor que 0');
    }
    const minText = cell('minStock');
    const minStock = minText ? parseNumber(minText) : 0;
    if (minStock === null || minStock < 0) {
      rowErrors.push('el stock mínimo debe ser un número de 0 o más (o vacío)');
    }

    if (rowErrors.length) {
      errors.push(`Fila ${line}: ${rowErrors.join('; ')}`);
      continue;
    }
    rows.push({
      line,
      greenhouse,
      product,
      ingredients: ingredientNames.map((name, i) => ({
        name,
        ...((concentrations as Concentration[])[i] ?? {
          concentration: null,
          concentrationUnit: null,
        }),
      })),
      categories,
      brand,
      unit,
      quantity: quantity!,
      unitCost: unitCost!,
      minStock: minStock!,
    });
  }

  const seen = new Map<string, number>();
  const firstOf = new Map<string, InventoryRow>();
  // The first spelling of each ingredient and category name.
  const spellings = new Map<string, { name: string; line: number }>();
  const sameSpelling = (row: InventoryRow, name: string, kind: string) => {
    const key = `${kind}|${normalize(name)}`;
    const first = spellings.get(key);
    if (!first) {
      spellings.set(key, { name, line: row.line });
    } else if (first.name !== name) {
      errors.push(
        `Fila ${row.line}: "${name}" está escrito distinto en la fila ${first.line} ("${first.name}"); escríbelo igual en todas las filas`,
      );
    }
  };

  for (const row of rows) {
    const key = `${normalize(row.greenhouse)}|${normalize(row.product)}`;
    const repeated = seen.get(key);
    if (repeated) {
      errors.push(
        `Fila ${row.line}: ${row.product} en ${row.greenhouse} ya está en la fila ${repeated}`,
      );
    } else {
      seen.set(key, row.line);
    }
    for (const ingredient of row.ingredients) {
      sameSpelling(row, ingredient.name, 'ingredient');
    }
    for (const category of row.categories) {
      sameSpelling(row, category, 'category');
    }

    // Product names are unique: the same name is the same product everywhere.
    const first = firstOf.get(normalize(row.product));
    if (!first) {
      firstOf.set(normalize(row.product), row);
    } else if (first.product !== row.product) {
      errors.push(
        `Fila ${row.line}: "${row.product}" está escrito distinto en la fila ${first.line} ("${first.product}"); escríbelo igual en todas las filas`,
      );
    } else {
      if (first.unit !== row.unit) {
        errors.push(
          `Fila ${row.line}: ${row.product} está en ${row.unit} y en la fila ${first.line} en ${first.unit}; un producto tiene una sola unidad`,
        );
      }
      if (compositionKey(first) !== compositionKey(row)) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene otros ingredientes activos o concentraciones que en la fila ${first.line}; escribe los mismos en todas sus filas`,
        );
      }
      if (!sameNames(first.categories, row.categories)) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene otras categorías que en la fila ${first.line}; escribe las mismas en todas sus filas`,
        );
      }
      if (first.brand !== row.brand) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene otra marca que en la fila ${first.line}; escribe la misma en todas sus filas`,
        );
      }
    }
  }

  return errors.length
    ? { ok: false, errors: byLine(errors), rows }
    : { ok: true, rows };
}

/** Sorts "Fila N: …" messages by row, keeping the order within a row. */
export function byLine(errors: string[]): string[] {
  const line = (error: string) => Number(/^Fila (\d+):/.exec(error)?.[1] ?? 0);
  return [...errors].sort((a, b) => line(a) - line(b));
}

/**
 * Checks the rows against the database: greenhouses must exist with that
 * exact name, products that already exist must keep their unit,
 * ingredients and categories, and a product can't get a second initial
 * count in a greenhouse where it already has stock. New categories, ingredients and products are
 * fine (the seed creates them), unless they only differ from an existing one
 * in accents or capitals.
 */
export function checkInventory(
  rows: InventoryRow[],
  context: InventoryContext,
): string[] {
  const errors: string[] = [];
  const greenhouses = new Set(context.greenhouses);
  const products = new Map(context.products.map((p) => [p.name, p]));
  const productsByNormalized = new Map(
    context.products.map((p) => [normalize(p.name), p]),
  );
  const categories = new Set(context.categories);
  const ingredients = new Set(context.ingredients);
  const stocked = new Set(
    (context.stocked ?? []).map((s) => `${s.product}|${s.greenhouse}`),
  );

  for (const row of rows) {
    if (!greenhouses.has(row.greenhouse)) {
      const close = context.greenhouses.find(
        (g) => normalize(g) === normalize(row.greenhouse),
      );
      errors.push(
        `Fila ${row.line}: el invernadero "${row.greenhouse}" no existe${
          close
            ? `; ¿quisiste decir "${close}"?`
            : ` (usa ${context.greenhouses.map((g) => `"${g}"`).join(', ')})`
        }`,
      );
    }
    if (stocked.has(`${row.product}|${row.greenhouse}`)) {
      errors.push(
        `Fila ${row.line}: ${row.product} ya tiene stock en ${row.greenhouse}; regístralo con un ingreso o un ajuste en la web`,
      );
    }
    for (const category of row.categories) {
      if (categories.has(category)) continue;
      const close = context.categories.find(
        (c) => normalize(c) === normalize(category),
      );
      if (close) {
        errors.push(
          `Fila ${row.line}: ya existe la categoría "${close}"; escríbela igual (aquí dice "${category}")`,
        );
      }
    }
    for (const { name } of row.ingredients) {
      if (ingredients.has(name)) continue;
      const close = context.ingredients.find(
        (i) => normalize(i) === normalize(name),
      );
      if (close) {
        errors.push(
          `Fila ${row.line}: ya existe el ingrediente activo "${close}"; escríbelo igual (aquí dice "${name}")`,
        );
      }
    }
    const existing = products.get(row.product);
    if (!existing) {
      const close = productsByNormalized.get(normalize(row.product));
      if (close) {
        errors.push(
          `Fila ${row.line}: ya existe el producto "${close.name}"; escríbelo igual (aquí dice "${row.product}")`,
        );
      }
      continue;
    }
    if (existing.unit !== row.unit) {
      errors.push(
        `Fila ${row.line}: ${row.product} ya existe en ${existing.unit}, no en ${row.unit}`,
      );
    }
    if (
      !sameNames(
        existing.ingredients,
        row.ingredients.map((i) => i.name),
      )
    ) {
      errors.push(
        `Fila ${row.line}: ${row.product} ya existe con ${existing.ingredients.join(', ')} como ingredientes activos; escribe los mismos`,
      );
    }
    if (!sameNames(existing.categories, row.categories)) {
      errors.push(
        `Fila ${row.line}: ${row.product} ya existe en ${existing.categories.join(', ')}; escribe las mismas categorías`,
      );
    }
  }
  return errors;
}

/**
 * A cell with several names: "Nitrógeno, Fósforo, Potasio" or
 * "Foliar / Fertilizante". Commas, semicolons or slashes separate them.
 */
export function splitList(text: string): string[] {
  return text
    .split(/[,;/]/)
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

type Concentration = Pick<
  InventoryIngredient,
  'concentration' | 'concentrationUnit'
>;

/**
 * One concentration per ingredient, in the same order, each as its label
 * writes it: "11%; 8%; 6%", "500 g/L", "50% p/v". They are split by
 * semicolons; with several ingredients and no semicolon, by commas (so
 * "11%, 8%" works but decimals with a comma need semicolons: "2,5%; 3%").
 * Slashes never split: they belong to g/L or p/v. Empty means none recorded,
 * and an empty part leaves that ingredient without one. A message when wrong.
 */
export function parseConcentrations(
  text: string,
  count: number,
): Concentration[] | string {
  const none = { concentration: null, concentrationUnit: null };
  if (!text.trim()) return Array.from({ length: count }, () => none);
  const parts = text.includes(';')
    ? text.split(';')
    : count > 1
      ? text.split(',')
      : [text];
  if (parts.length !== count) {
    return count === 1
      ? 'hay varias concentraciones para un solo ingrediente activo'
      : `hay ${parts.length} ${parts.length === 1 ? 'concentración' : 'concentraciones'} para ${count} ingredientes activos; escribe una por ingrediente, en el mismo orden, separadas con ";"`;
  }
  const values: Concentration[] = [];
  for (const part of parts) {
    if (!part.trim()) {
      values.push(none);
      continue;
    }
    const parsed = parseConcentration(part);
    if (!parsed.ok) return parsed.message;
    values.push({
      concentration: parsed.value,
      concentrationUnit: parsed.unit,
    });
  }
  return values;
}

function hasRepeated(names: string[]): boolean {
  return new Set(names.map(normalize)).size !== names.length;
}

/** The same names, in any order. */
function sameNames(a: string[], b: string[]): boolean {
  const key = (names: string[]) => [...names].sort().join('|');
  return key(a) === key(b);
}

/** Ingredients with their concentrations, in any order. */
function compositionKey(row: InventoryRow): string {
  return row.ingredients
    .map(
      (i) => `${i.name}=${i.concentration ?? ''}${i.concentrationUnit ?? ''}`,
    )
    .sort()
    .join('|');
}

/** "25.50", "25,50" or "1 234,5" → number; null when it is not one. */
function parseNumber(text: string): number | null {
  let value = text.replace(/\s/g, '');
  if (!value) return null;
  if (value.includes(',') && !value.includes('.'))
    value = value.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
  return Number(value);
}

/** Lowercase without accents or extra spaces, to compare names and headers. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
