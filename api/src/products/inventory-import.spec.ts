import { describe, expect, it } from 'vitest';
import {
  checkInventory,
  parseConcentrations,
  parseCsv,
  parseInventory,
  splitList,
} from './inventory-import.js';

const HEADER =
  'Invernadero,Producto,Ingrediente activo,Categoría,Unidad,Cantidad,Costo unitario,Stock mínimo';

const context = {
  greenhouses: ['El Dorado', 'Bungalows', 'Carmen Alto'],
  categories: ['Químico', 'Fertilizante'],
  ingredients: ['Abamectina', 'Magnesio'],
  products: [
    {
      name: 'Filter',
      unit: 'L' as const,
      ingredients: ['Abamectina'],
      categories: ['Químico'],
    },
    {
      name: 'Sulfato',
      unit: 'KG' as const,
      ingredients: ['Magnesio'],
      categories: ['Fertilizante'],
    },
  ],
};

function rowsOf(text: string) {
  const result = parseInventory(text);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.rows;
}

function errorsOf(text: string) {
  const result = parseInventory(text);
  return result.ok ? [] : result.errors;
}

describe('parseCsv', () => {
  it('reads quoted fields, escaped quotes and skips blank lines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,2\n')).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 2, fields: ['x, y', 'say "hi"'] },
      { line: 4, fields: ['1', '2'] },
    ]);
  });

  it('uses semicolons when the header does', () => {
    expect(parseCsv('a;b\n1,5;2')[1].fields).toEqual(['1,5', '2']);
  });
});

describe('parseInventory', () => {
  it('reads each row, with units and decimals written either way', () => {
    const rows = rowsOf(
      `﻿${HEADER}\nCarmen Alto,Bayfolan,NPK,Fertilizante,lt,10,25.50,2\nBungalows,Bayfolan,NPK,Fertilizante,L,"0,5",24,\n`,
    );
    expect(rows).toEqual([
      {
        line: 2,
        greenhouse: 'Carmen Alto',
        product: 'Bayfolan',
        ingredients: [
          { name: 'NPK', concentration: null, concentrationUnit: null },
        ],
        categories: ['Fertilizante'],
        brand: null,
        unit: 'L',
        quantity: 10,
        unitCost: 25.5,
        minStock: 2,
      },
      expect.objectContaining({
        line: 3,
        quantity: 0.5,
        unitCost: 24,
        minStock: 0,
      }),
    ]);
  });

  it('accepts headers in any order, case or accents', () => {
    const rows = rowsOf(
      'stock minimo;costo unitario;cantidad;unidad;categoria;INGREDIENTE ACTIVO;producto;INVERNADERO\n1;30;4;KG;Fertilizante;Magnesio;Sulfato;El Dorado',
    );
    expect(rows[0]).toMatchObject({
      greenhouse: 'El Dorado',
      unit: 'KG',
      minStock: 1,
    });
  });

  it('names the missing columns', () => {
    expect(errorsOf('Invernadero,Producto\nEl Dorado,Filter')[0]).toMatch(
      /Faltan columnas: ingrediente activo, categoria, unidad, cantidad, costo unitario, stock minimo/,
    );
  });

  it('reports every bad row with its line', () => {
    expect(
      errorsOf(
        `${HEADER}\n,Filter,Abamectina,Químico,ML,-1,0,x\nEl Dorado,Filter,Abamectina,Químico,L,1,30,0`,
      ),
    ).toEqual([
      'Fila 2: falta el invernadero; unidad "ML" no válida (usa L, KG o G); la cantidad debe ser un número de 0 o más; el costo unitario debe ser un número mayor que 0; el stock mínimo debe ser un número de 0 o más (o vacío)',
    ]);
  });

  it('rejects a product twice in a greenhouse', () => {
    expect(
      errorsOf(
        `${HEADER}\nEl Dorado,Filter,Abamectina,Químico,L,1,30,0\nEl Dorado,Filter,Abamectina,Químico,L,2,30,0`,
      ),
    ).toContain('Fila 3: Filter en El Dorado ya está en la fila 2');
  });

  it('keeps one unit, composition, categories and spelling per product across greenhouses', () => {
    const errors = errorsOf(
      `${HEADER}\nEl Dorado,Filter,Abamectina,Químico,L,1,30,0\nBungalows,Filter,Cobre,Químico/Foliar,KG,1,30,0\nCarmen Alto,FILTER,Abamectina,Químico,L,1,30,0`,
    );
    expect(errors).toEqual([
      'Fila 3: Filter está en KG y en la fila 2 en L; un producto tiene una sola unidad',
      'Fila 3: Filter tiene otros ingredientes activos o concentraciones que en la fila 2; escribe los mismos en todas sus filas',
      'Fila 3: Filter tiene otras categorías que en la fila 2; escribe las mismas en todas sus filas',
      'Fila 4: "FILTER" está escrito distinto en la fila 2 ("Filter"); escríbelo igual en todas las filas',
    ]);
  });

  it('reads several ingredients with their concentrations and several categories', () => {
    const header = `${HEADER},Concentración`;
    const [row] = rowsOf(
      `${header}\nBungalows,Fertichem,"Nitrógeno, Fósforo, Potasio",Foliar/ Fertilizante,L,18,40,0,"11%,8%,6%"`,
    );
    expect(row).toMatchObject({
      ingredients: [
        { name: 'Nitrógeno', concentration: 11, concentrationUnit: 'PERCENT' },
        { name: 'Fósforo', concentration: 8, concentrationUnit: 'PERCENT' },
        { name: 'Potasio', concentration: 6, concentrationUnit: 'PERCENT' },
      ],
      categories: ['Foliar', 'Fertilizante'],
    });
  });

  it('lets an ingredient or category be in many products and the order of names vary', () => {
    expect(
      errorsOf(
        `${HEADER}\nEl Dorado,SunOff,Magnesio,Fertilizante,L,1,30,0\nEl Dorado,MagPlus,Magnesio,Químico;Fertilizante,KG,1,30,0\nBungalows,MagPlus,Magnesio,Fertilizante;Químico,KG,1,30,0`,
      ),
    ).toEqual([]);
  });

  it('keeps one spelling per ingredient and category, and no repeats in a cell', () => {
    expect(
      errorsOf(
        `${HEADER}\nEl Dorado,SunOff,Magnesio,Fertilizante,L,1,30,0\nEl Dorado,MagPlus,magnesio,Fertilizante;fertilizante,KG,1,30,0\nEl Dorado,Npk,"Boro, boro",Químico,KG,1,30,0`,
      ),
    ).toEqual([
      'Fila 3: una categoría está repetida',
      'Fila 4: un ingrediente activo está repetido',
    ]);
    expect(
      errorsOf(
        `${HEADER}\nEl Dorado,SunOff,Magnesio,Fertilizante,L,1,30,0\nEl Dorado,MagPlus,magnesio,fertilizante,KG,1,30,0`,
      ),
    ).toEqual([
      'Fila 3: "magnesio" está escrito distinto en la fila 2 ("Magnesio"); escríbelo igual en todas las filas',
      'Fila 3: "fertilizante" está escrito distinto en la fila 2 ("Fertilizante"); escríbelo igual en todas las filas',
    ]);
  });

  it('reads the optional concentration and brand, the same in every row', () => {
    const header = `${HEADER},Concentración,Marca`;
    expect(
      rowsOf(
        `${header}\nEl Dorado,SunOff,Magnesio,Fertilizante,L,1,30,0,50%,Agrovet`,
      )[0],
    ).toMatchObject({
      ingredients: [
        { name: 'Magnesio', concentration: 50, concentrationUnit: 'PERCENT' },
      ],
      brand: 'Agrovet',
    });
    expect(
      errorsOf(
        `${header}\nEl Dorado,SunOff,Magnesio,Fertilizante,L,1,30,0,50,Agrovet\nBungalows,SunOff,Magnesio,Fertilizante,L,1,30,0,,Agrovet\nCarmen Alto,X,Magnesio,Fertilizante,L,1,30,0,150,`,
      ),
    ).toEqual([
      'Fila 3: SunOff tiene otros ingredientes activos o concentraciones que en la fila 2; escribe los mismos en todas sus filas',
      'Fila 4: la concentración en % debe ser mayor que 0 y hasta 100',
    ]);
  });

  it('keeps the readable rows and sorts the errors by row', () => {
    const result = parseInventory(
      `${HEADER}\nEl Dorado,Filter,Abamectina,Químico,L,1,30,0\nEl Dorado,Filter,Abamectina,Químico,L,2,30,0\nBungalows,Urea,Nitrógeno,Químico,ML,1,5,0`,
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        'Fila 3: Filter en El Dorado ya está en la fila 2',
        'Fila 4: unidad "ML" no válida (usa L, KG o G)',
      ],
      rows: [
        expect.objectContaining({ line: 2 }),
        expect.objectContaining({ line: 3 }),
      ],
    });
  });

  it('fails on an empty file or a table without rows', () => {
    expect(errorsOf('')).toEqual(['El archivo está vacío']);
    expect(errorsOf(HEADER)).toEqual(['La tabla no tiene filas']);
  });
});

describe('checkInventory', () => {
  it('accepts new products, ingredients and categories', () => {
    const rows = rowsOf(
      `${HEADER}\nBungalows,Bayfolan,"Boro, Magnesio","Foliares, Químico",L,1,30,0`,
    );
    expect(checkInventory(rows, context)).toEqual([]);
  });

  it('needs the exact greenhouse name, suggesting the close one', () => {
    const rows = rowsOf(
      `${HEADER}\nCarmen alto,Filter,Abamectina,Químico,L,1,30,0\nLa Joya,Filter,Abamectina,Químico,L,1,30,0`,
    );
    expect(checkInventory(rows, context)).toEqual([
      'Fila 2: el invernadero "Carmen alto" no existe; ¿quisiste decir "Carmen Alto"?',
      'Fila 3: el invernadero "La Joya" no existe (usa "El Dorado", "Bungalows", "Carmen Alto")',
    ]);
  });

  it('keeps existing products as they are and avoids near-duplicates', () => {
    const rows = rowsOf(
      `${HEADER}\nEl Dorado,Sulfato,Magnesio,Fertilizante,L,1,30,0\nBungalows,filter,Abamectina,Fertilizante,L,1,30,0\nBungalows,Urea,Nitrógeno,quimico,KG,1,30,0`,
    );
    expect(checkInventory(rows, context)).toEqual([
      'Fila 2: Sulfato ya existe en KG, no en L',
      'Fila 3: ya existe el producto "Filter"; escríbelo igual (aquí dice "filter")',
      'Fila 4: ya existe la categoría "Químico"; escríbela igual (aquí dice "quimico")',
    ]);
  });

  it('keeps existing products with their ingredients and categories, and avoids near-duplicate ingredients', () => {
    const rows = rowsOf(
      `${HEADER}\nEl Dorado,Sulfato,Cobre,Químico,KG,1,30,0\nBungalows,Cuprax,"Cobre, magnesio",Fertilizante,L,1,30,0`,
    );
    expect(checkInventory(rows, context)).toEqual([
      'Fila 2: Sulfato ya existe con Magnesio como ingredientes activos; escribe los mismos',
      'Fila 2: Sulfato ya existe en Fertilizante; escribe las mismas categorías',
      'Fila 3: ya existe el ingrediente activo "Magnesio"; escríbelo igual (aquí dice "magnesio")',
    ]);
  });

  it('adds an existing product to a new greenhouse, but not where it already has stock', () => {
    const rows = rowsOf(
      `${HEADER}\nBungalows,Filter,Abamectina,Químico,L,1,30,0\nEl Dorado,Filter,Abamectina,Químico,L,1,30,0`,
    );
    const stocked = [{ product: 'Filter', greenhouse: 'Bungalows' }];
    expect(checkInventory(rows, { ...context, stocked })).toEqual([
      'Fila 2: Filter ya tiene stock en Bungalows; regístralo con un ingreso o un ajuste en la web',
    ]);
  });
});

describe('splitList', () => {
  it('splits on commas, semicolons or slashes and trims', () => {
    expect(splitList('Foliares/ fertilizantes')).toEqual([
      'Foliares',
      'fertilizantes',
    ]);
    expect(splitList(' N ;P,  K ,')).toEqual(['N', 'P', 'K']);
  });
});

describe('parseConcentrations', () => {
  const pct = (concentration: number) => ({
    concentration,
    concentrationUnit: 'PERCENT',
  });

  it('pairs one concentration with each ingredient, in its unit', () => {
    expect(parseConcentrations('11%,8%,6%', 3)).toEqual([
      pct(11),
      pct(8),
      pct(6),
    ]);
    expect(parseConcentrations('2,5; 3', 2)).toEqual([pct(2.5), pct(3)]);
    expect(parseConcentrations('2,5', 1)).toEqual([pct(2.5)]);
    expect(parseConcentrations('', 2)).toEqual([
      { concentration: null, concentrationUnit: null },
      { concentration: null, concentrationUnit: null },
    ]);
    expect(parseConcentrations('10;', 2)).toEqual([
      pct(10),
      { concentration: null, concentrationUnit: null },
    ]);
  });

  it('reads g/L, g/kg, ml/L and percents with their basis', () => {
    expect(parseConcentrations('500 g/L', 1)).toEqual([
      { concentration: 500, concentrationUnit: 'G_L' },
    ]);
    expect(
      parseConcentrations('20 g/kg; 50% p/p; 12,5 %p/v; 10 ml/L; 5% v/v', 5),
    ).toEqual([
      { concentration: 20, concentrationUnit: 'G_KG' },
      { concentration: 50, concentrationUnit: 'PERCENT_WW' },
      { concentration: 12.5, concentrationUnit: 'PERCENT_WV' },
      { concentration: 10, concentrationUnit: 'ML_L' },
      { concentration: 5, concentrationUnit: 'PERCENT_VV' },
    ]);
  });

  it('explains a count that does not match, a bad value or an unknown unit', () => {
    expect(parseConcentrations('11, 8', 3)).toMatch(
      /hay 2 concentraciones para 3 ingredientes activos/,
    );
    expect(parseConcentrations('10; 20', 1)).toBe(
      'hay varias concentraciones para un solo ingrediente activo',
    );
    expect(parseConcentrations('120, 5', 2)).toBe(
      'la concentración en % debe ser mayor que 0 y hasta 100',
    );
    expect(parseConcentrations('2500 g/L', 1)).toBe(
      'la concentración en g/L debe ser mayor que 0 y hasta 2000',
    );
    expect(parseConcentrations('5 ppm', 1)).toMatch(
      /la concentración "5 ppm" no se entiende/,
    );
  });
});
