/**
 * Production seed: the initial inventory counted at go-live (PLAN §14,
 * "Puesta en marcha"). It can run several times, one table per part, as the
 * counts come in:
 *
 *   pnpm db:seed:inventory <archivo.csv> <fecha YYYY-MM-DD> <email del admin>
 *
 * It checks the whole table first and writes nothing if any row is wrong.
 * Then, in one transaction, it creates the missing categories, active
 * ingredients and products,
 * each product's minimum in each greenhouse and one INITIAL movement per row.
 * A row is refused when its product already has movements in that greenhouse:
 * from then on its stock changes with entries or adjustments.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  StockMovementType,
} from '../src/generated/prisma/client.js';
import { todayInPeru, toDbDate } from '../src/common/peru-date.js';
import {
  byLine,
  checkInventory,
  parseInventory,
} from '../src/products/inventory-import.js';
import { STOCK_UNITS, type StockUnit } from '../src/products/units.js';

const USAGE =
  'Uso: pnpm db:seed:inventory <archivo.csv> <fecha YYYY-MM-DD> <email del admin>';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});

/** Stops with the messages, writing nothing. */
class Abort extends Error {
  constructor(readonly messages: string[]) {
    super(messages.join('\n'));
  }
}

async function main(): Promise<void> {
  const [file, date, email] = process.argv.slice(2);
  if (!file || !date || !email) throw new Abort([USAGE]);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(toDbDate(date).getTime())
  ) {
    throw new Abort([`La fecha "${date}" no es válida; usa YYYY-MM-DD`, USAGE]);
  }
  if (date > todayInPeru())
    throw new Abort(['La fecha del conteo no puede ser posterior a hoy']);

  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Abort([`No se pudo leer el archivo ${file}`]);
  }
  const parsed = parseInventory(text);
  // Without readable rows (bad header, empty table) there is nothing to check further.
  if (!parsed.ok && !parsed.rows.length) throw new Abort(parsed.errors);
  const { rows } = parsed;

  const [stocked, admin, greenhouses, categories, ingredients, products] =
    await Promise.all([
      stockedPairs(prisma),
      prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
      }),
      prisma.greenhouse.findMany({ select: { id: true, name: true } }),
      prisma.productCategory.findMany({ select: { id: true, name: true } }),
      prisma.activeIngredient.findMany({ select: { id: true, name: true } }),
      prisma.product.findMany({
        select: {
          id: true,
          name: true,
          unit: true,
          ingredients: { select: { ingredient: { select: { name: true } } } },
          categories: { select: { category: { select: { name: true } } } },
        },
      }),
    ]);
  if (!admin) {
    throw new Abort([
      `No existe el usuario ${email}: debe entrar una vez a la web antes de ejecutar el seed`,
    ]);
  }

  const dbErrors = checkInventory(rows, {
    greenhouses: greenhouses.map((g) => g.name),
    categories: categories.map((c) => c.name),
    ingredients: ingredients.map((i) => i.name),
    products: products
      .filter((p): p is typeof p & { unit: StockUnit } =>
        (STOCK_UNITS as readonly string[]).includes(p.unit),
      )
      .map((p) => ({
        name: p.name,
        unit: p.unit,
        ingredients: p.ingredients.map((i) => i.ingredient.name),
        categories: p.categories.map((c) => c.category.name),
      })),
    stocked,
  });
  const errors = byLine([...(parsed.ok ? [] : parsed.errors), ...dbErrors]);
  if (errors.length) throw new Abort(errors);

  const greenhouseIds = new Map(greenhouses.map((g) => [g.name, g.id]));
  const categoryIds = new Map(categories.map((c) => [c.name, c.id]));
  const ingredientIds = new Map(ingredients.map((i) => [i.name, i.id]));
  const productIds = new Map(products.map((p) => [p.name, p.id]));
  const created = { categories: 0, ingredients: 0, products: 0 };

  await prisma.$transaction(
    async (tx) => {
      // Checked again inside the transaction, in case stock came in meanwhile.
      const now = new Set(
        (await stockedPairs(tx)).map((s) => `${s.product}|${s.greenhouse}`),
      );
      const taken = rows.filter((row) =>
        now.has(`${row.product}|${row.greenhouse}`),
      );
      if (taken.length) {
        throw new Abort(
          taken.map(
            (row) =>
              `Fila ${row.line}: ${row.product} recibió stock en ${row.greenhouse} mientras se cargaba`,
          ),
        );
      }
      for (const row of rows) {
        let productId = productIds.get(row.product);
        if (!productId) {
          const composition = [];
          for (const [order, ingredient] of row.ingredients.entries()) {
            let ingredientId = ingredientIds.get(ingredient.name);
            if (!ingredientId) {
              ingredientId = (
                await tx.activeIngredient.create({
                  data: { name: ingredient.name },
                })
              ).id;
              ingredientIds.set(ingredient.name, ingredientId);
              created.ingredients++;
            }
            composition.push({
              ingredientId,
              concentration: ingredient.concentration,
              concentrationUnit: ingredient.concentrationUnit,
              order,
            });
          }
          const categoryLinks = [];
          for (const name of row.categories) {
            let categoryId = categoryIds.get(name);
            if (!categoryId) {
              categoryId = (await tx.productCategory.create({ data: { name } }))
                .id;
              categoryIds.set(name, categoryId);
              created.categories++;
            }
            categoryLinks.push({ categoryId });
          }
          productId = (
            await tx.product.create({
              data: {
                name: row.product,
                brand: row.brand,
                unit: row.unit,
                ingredients: { create: composition },
                categories: { create: categoryLinks },
              },
            })
          ).id;
          productIds.set(row.product, productId);
          created.products++;
        }
        const greenhouseId = greenhouseIds.get(row.greenhouse)!;
        await tx.productGreenhouse.upsert({
          where: { productId_greenhouseId: { productId, greenhouseId } },
          update: { minStock: row.minStock },
          create: { productId, greenhouseId, minStock: row.minStock },
        });
        await tx.stockMovement.create({
          data: {
            productId,
            greenhouseId,
            type: StockMovementType.INITIAL,
            date: toDbDate(date),
            quantity: row.quantity,
            unitCost: row.unitCost,
            userId: admin.id,
          },
        });
      }
    },
    { timeout: 120_000 },
  );

  console.log(
    `Inventario inicial cargado al ${date}: ${rows.length} filas, ` +
      `nuevos: ${created.products} ${created.products === 1 ? 'producto' : 'productos'}, ` +
      `${created.ingredients} ${created.ingredients === 1 ? 'ingrediente activo' : 'ingredientes activos'} y ` +
      `${created.categories} ${created.categories === 1 ? 'categoría' : 'categorías'}.`,
  );
}

/** Product and greenhouse names of every pair that already has movements. */
async function stockedPairs(
  db: Pick<PrismaClient, 'stockMovement'>,
): Promise<{ product: string; greenhouse: string }[]> {
  const moved = await db.stockMovement.findMany({
    distinct: ['productId', 'greenhouseId'],
    select: {
      product: { select: { name: true } },
      greenhouse: { select: { name: true } },
    },
  });
  return moved.map((m) => ({
    product: m.product.name,
    greenhouse: m.greenhouse.name,
  }));
}

main()
  .catch((error) => {
    if (error instanceof Abort) {
      console.error(
        'No se guardó nada.\n' + error.messages.map((m) => `- ${m}`).join('\n'),
      );
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
