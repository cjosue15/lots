import { Injectable, NotFoundException } from '@nestjs/common';
import {
  type ConcentrationUnit,
  type DoseUnit,
  Prisma,
  StockMovementType,
} from '../generated/prisma/client.js';
import { fromDbDate, toDbDate } from '../common/peru-date.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { applicationCost, type PricedEntry } from './costing.js';
import { round } from './units.js';

export interface ProductCost {
  productId: string;
  name: string;
  /** Its composition, in order. */
  ingredients: {
    name: string;
    concentration: number | null;
    concentrationUnit: ConcentrationUnit | null;
  }[];
  /** Its categories' names. */
  categories: string[];
  unit: DoseUnit;
  /** Total used, in the product's unit. */
  quantity: number;
  cost: number;
}

/**
 * What the products of one category cost together. A product in several
 * categories counts whole in each, so these don't add up to the total. No
 * quantity: units and concentrations differ.
 */
export interface CategoryCost {
  categoryId: string;
  name: string;
  /** Products of this category with some cost in the range. */
  products: number;
  cost: number;
}

export interface CycleCost {
  total: number;
  /** Most expensive first. */
  products: ProductCost[];
}

export interface CycleCostRow {
  cycle: {
    id: string;
    number: number;
    status: 'ACTIVE' | 'CLOSED';
    startDate: string;
    endDate: string | null;
  };
  lot: { id: string; number: number; greenhouse: string };
  total: number;
  /** Logs and mixes (PLAN §15) with some product cost: a mix counts once. */
  applications: number;
}

export interface CostReport {
  total: number;
  /** By greenhouse, lot and cycle number. */
  cycles: CycleCostRow[];
  /** Most expensive first. */
  products: ProductCost[];
  /** Most expensive first; they overlap (see CategoryCost). */
  categories: CategoryCost[];
}

const cycleSelect = {
  id: true,
  number: true,
  status: true,
  startDate: true,
  endDate: true,
  lot: {
    select: {
      id: true,
      number: true,
      greenhouse: { select: { name: true } },
    },
  },
} satisfies Prisma.CycleSelect;

const applicationSelect = {
  productId: true,
  date: true,
  quantity: true,
  product: {
    select: {
      name: true,
      unit: true,
      ingredients: {
        orderBy: { order: 'asc' },
        select: {
          concentration: true,
          concentrationUnit: true,
          ingredient: { select: { name: true } },
        },
      },
      categories: {
        orderBy: { category: { name: 'asc' } },
        select: { category: { select: { id: true, name: true } } },
      },
    },
  },
  actionLogProduct: {
    select: {
      actionLog: { select: { id: true, cycle: { select: cycleSelect } } },
    },
  },
  // A mix's kilos (PLAN §15): they cost the cycle on the mix's date.
  mixProduct: {
    select: { mix: { select: { id: true, cycle: { select: cycleSelect } } } },
  },
} satisfies Prisma.StockMovementSelect;

type ApplicationRow = Prisma.StockMovementGetPayload<{
  select: typeof applicationSelect;
}>;

/** A movement that costs a cycle, with its price. */
interface Priced {
  row: ApplicationRow;
  cost: number;
  cycle: Prisma.CycleGetPayload<{ select: typeof cycleSelect }>;
  /** The log or the mix it belongs to: each counts once as an application. */
  sourceId: string;
}

/**
 * What applications cost (PLAN §14, "Costo"): quantity used × the product's
 * average price as of the application day. A mix (PLAN §15) costs its cycle
 * whole on the day it is prepared, however its liters are applied later.
 * Calculated on demand, never stored. Admin only.
 */
@Injectable()
export class CostsService {
  constructor(private readonly prisma: PrismaService) {}

  async cycle(cycleId: string): Promise<CycleCost> {
    const cycle = await this.prisma.cycle.findUnique({
      where: { id: cycleId },
    });
    if (!cycle) throw new NotFoundException('El ciclo no existe');
    const priced = await this.priceApplications({
      OR: [
        { actionLogProduct: { actionLog: { cycleId } } },
        { mixProduct: { mix: { cycleId } } },
      ],
    });
    const products = byProduct(priced);
    return { total: sum(products.map((p) => p.cost)), products };
  }

  /** Applications dated between `from` and `to` (both optional, inclusive). */
  async report(from?: string, to?: string): Promise<CostReport> {
    const priced = await this.priceApplications({
      date: {
        gte: from ? toDbDate(from) : undefined,
        lte: to ? toDbDate(to) : undefined,
      },
    });

    const cycles = new Map<string, CycleCostRow & { logs: Set<string> }>();
    for (const {
      cost,
      cycle: { lot, ...cycle },
      sourceId,
    } of priced) {
      const entry = cycles.get(cycle.id) ?? {
        cycle: {
          ...cycle,
          startDate: fromDbDate(cycle.startDate),
          endDate: cycle.endDate ? fromDbDate(cycle.endDate) : null,
        },
        lot: {
          id: lot.id,
          number: lot.number,
          greenhouse: lot.greenhouse.name,
        },
        total: 0,
        applications: 0,
        logs: new Set<string>(),
      };
      entry.total = round(entry.total + cost, 2);
      entry.logs.add(sourceId);
      entry.applications = entry.logs.size;
      cycles.set(cycle.id, entry);
    }

    const rows = [...cycles.values()]
      .map(({ logs: _logs, ...row }) => row)
      .sort(
        (a, b) =>
          a.lot.greenhouse.localeCompare(b.lot.greenhouse, 'es') ||
          a.lot.number - b.lot.number ||
          b.cycle.number - a.cycle.number,
      );
    const products = byProduct(priced);
    return {
      total: sum(products.map((p) => p.cost)),
      cycles: rows,
      products,
      categories: byCategory(priced),
    };
  }

  /** Application and mix movements matching `where`, each with its cost and cycle. */
  private async priceApplications(
    where: Prisma.StockMovementWhereInput,
  ): Promise<Priced[]> {
    const rows = await this.prisma.stockMovement.findMany({
      where: {
        AND: [
          where,
          {
            OR: [
              {
                type: StockMovementType.APPLICATION,
                actionLogProductId: { not: null },
              },
              { type: StockMovementType.MIX, mixProductId: { not: null } },
            ],
          },
        ],
      },
      select: applicationSelect,
    });
    if (!rows.length) return [];

    const entries = await this.prisma.stockMovement.findMany({
      where: {
        productId: { in: [...new Set(rows.map((row) => row.productId))] },
        type: { in: [StockMovementType.INITIAL, StockMovementType.ENTRY] },
        unitCost: { not: null },
      },
      select: { productId: true, date: true, quantity: true, unitCost: true },
    });
    const byId = new Map<string, PricedEntry[]>();
    for (const entry of entries) {
      byId.set(entry.productId, [
        ...(byId.get(entry.productId) ?? []),
        {
          date: fromDbDate(entry.date),
          quantity: entry.quantity,
          unitCost: entry.unitCost!,
        },
      ]);
    }

    return rows.map((row) => {
      const source = row.actionLogProduct?.actionLog ?? row.mixProduct!.mix;
      return {
        row,
        // Movements are negative. 0 only while the product has no entry at all.
        cost:
          applicationCost(
            byId.get(row.productId) ?? [],
            fromDbDate(row.date),
            -row.quantity,
          ) ?? 0,
        cycle: source.cycle,
        sourceId: source.id,
      };
    });
  }
}

function byProduct(priced: Priced[]): ProductCost[] {
  const products = new Map<string, ProductCost>();
  for (const { row, cost } of priced) {
    const product = products.get(row.productId) ?? {
      productId: row.productId,
      name: row.product.name,
      ingredients: row.product.ingredients.map((i) => ({
        name: i.ingredient.name,
        concentration: i.concentration,
        concentrationUnit: i.concentrationUnit,
      })),
      categories: row.product.categories.map((c) => c.category.name),
      unit: row.product.unit,
      quantity: 0,
      cost: 0,
    };
    product.quantity = round(product.quantity - row.quantity);
    product.cost = round(product.cost + cost, 2);
    products.set(row.productId, product);
  }
  return [...products.values()].sort((a, b) => b.cost - a.cost);
}

/** Each product counts whole in every one of its categories. */
function byCategory(priced: Priced[]): CategoryCost[] {
  const categories = new Map<
    string,
    CategoryCost & { productIds: Set<string> }
  >();
  for (const { row, cost } of priced) {
    for (const { category } of row.product.categories) {
      const entry = categories.get(category.id) ?? {
        categoryId: category.id,
        name: category.name,
        products: 0,
        cost: 0,
        productIds: new Set<string>(),
      };
      entry.cost = round(entry.cost + cost, 2);
      entry.productIds.add(row.productId);
      entry.products = entry.productIds.size;
      categories.set(category.id, entry);
    }
  }
  return [...categories.values()]
    .map(({ productIds: _ids, ...entry }) => entry)
    .sort((a, b) => b.cost - a.cost);
}

function sum(values: number[]): number {
  return round(
    values.reduce((total, value) => total + value, 0),
    2,
  );
}
