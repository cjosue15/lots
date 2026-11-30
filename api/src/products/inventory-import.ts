/**
 * Initial inventory for go-live (PLAN §14, "Puesta en marcha"): parses and
 * checks the counted table before the production seed writes anything. Pure
 * functions; `prisma/seed-inventory.ts` does the reading and the writing.
 */
import { type StockUnit } from './units.js';

/** One counted product in one greenhouse. */
export interface InventoryRow {
  /** Line in the file (the header is line 1), for error messages. */
  line: number;
  greenhouse: string;
  product: string;
  /** Main active ingredient. */
  ingredient: string;
  /** The ingredient's. */
  category: string;
  /** Percent of the ingredient; null when the cell is empty. */
  concentration: number | null;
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
  /** Existing ingredients: their category must match the table's. */
  ingredients: { name: string; category: string }[];
  /** Existing products: their ingredient and unit must match the table's. */
  products: { name: string; ingredient: string; unit: StockUnit }[];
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
 * database: columns, units, numbers, repeated rows, products whose ingredient,
 * concentration, brand or unit differ between rows, and ingredients whose
 * category does. Every problem is reported at once.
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
    const ingredient = required('ingredient', 'el ingrediente activo');
    const category = required('category', 'la categoría');
    const concentrationText = cell('concentration').replace(/%$/, '').trim();
    const concentration = concentrationText
      ? parseNumber(concentrationText)
      : null;
    if (
      concentrationText &&
      (concentration === null || concentration <= 0 || concentration > 100)
    ) {
      rowErrors.push(
        'la concentración debe ser un porcentaje mayor que 0 y hasta 100 (o vacía)',
      );
    }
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
      ingredient,
      category,
      concentration,
      brand,
      unit,
      quantity: quantity!,
      unitCost: unitCost!,
      minStock: minStock!,
    });
  }

  const seen = new Map<string, number>();
  const firstOf = new Map<string, InventoryRow>();
  const firstIngredient = new Map<string, InventoryRow>();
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
      if (first.ingredient !== row.ingredient) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene "${row.ingredient}" y en la fila ${first.line} "${first.ingredient}"; un producto tiene un solo ingrediente activo principal`,
        );
      }
      if (first.concentration !== row.concentration) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene otra concentración que en la fila ${first.line}; escribe la misma en todas sus filas`,
        );
      }
      if (first.brand !== row.brand) {
        errors.push(
          `Fila ${row.line}: ${row.product} tiene otra marca que en la fila ${first.line}; escribe la misma en todas sus filas`,
        );
      }
    }

    // The category belongs to the ingredient: the same for all its rows.
    const ingredient = firstIngredient.get(normalize(row.ingredient));
    if (!ingredient) {
      firstIngredient.set(normalize(row.ingredient), row);
    } else if (ingredient.ingredient !== row.ingredient) {
      errors.push(
        `Fila ${row.line}: "${row.ingredient}" está escrito distinto en la fila ${ingredient.line} ("${ingredient.ingredient}"); escríbelo igual en todas las filas`,
      );
    } else if (ingredient.category !== row.category) {
      errors.push(
        `Fila ${row.line}: ${row.ingredient} es "${row.category}" y en la fila ${ingredient.line} "${ingredient.category}"; un ingrediente activo tiene una sola categoría`,
      );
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
 * exact name, products that already exist must keep their unit and
 * ingredient, and ingredients that already exist their category. New
 * categories, ingredients and products are fine (the seed creates them),
 * unless they only differ from an existing one in accents or capitals.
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
  const ingredients = new Map(context.ingredients.map((i) => [i.name, i]));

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
    if (!categories.has(row.category)) {
      const close = context.categories.find(
        (c) => normalize(c) === normalize(row.category),
      );
      if (close) {
        errors.push(
          `Fila ${row.line}: ya existe la categoría "${close}"; escríbela igual (aquí dice "${row.category}")`,
        );
      }
    }
    const ingredient = ingredients.get(row.ingredient);
    if (ingredient && ingredient.category !== row.category) {
      errors.push(
        `Fila ${row.line}: ${row.ingredient} ya existe en la categoría "${ingredient.category}", no en "${row.category}"`,
      );
    } else if (!ingredient) {
      const close = context.ingredients.find(
        (i) => normalize(i.name) === normalize(row.ingredient),
      );
      if (close) {
        errors.push(
          `Fila ${row.line}: ya existe el ingrediente activo "${close.name}"; escríbelo igual (aquí dice "${row.ingredient}")`,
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
    if (existing.ingredient !== row.ingredient) {
      errors.push(
        `Fila ${row.line}: ${row.product} ya existe con el ingrediente activo "${existing.ingredient}", no "${row.ingredient}"`,
      );
    }
  }
  return errors;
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
