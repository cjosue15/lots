import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type ApplicationMethod,
  type ConcentrationUnit,
  type DoseUnit,
  Prisma,
  StockMovementType,
} from '../generated/prisma/client.js';
import { fromDbDate, todayInPeru, toDbDate } from '../common/peru-date.js';
import type { AuthUser } from '../auth/auth-user.js';
import {
  assertGreenhouse,
  canSeeGreenhouse,
  greenhouseFilter,
} from '../auth/greenhouse-scope.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateCategory,
  CreateIngredient,
  CreateProduct,
  StockAdjustment,
  StockEntry,
  StockTransfer,
  UpdateCategory,
  UpdateIngredient,
  UpdateProduct,
} from './products.schemas.js';
import { convert, round, sameKind } from './units.js';

export interface NamedRef {
  id: string;
  name: string;
}

/** One active ingredient of a product, with its concentration as written on the label. */
export interface ProductIngredientInfo extends NamedRef {
  concentration: number | null;
  /** Set whenever concentration is. */
  concentrationUnit: ConcentrationUnit | null;
}

/** Name (commercial), composition and categories. */
export interface ProductInfo {
  id: string;
  name: string;
  unit: DoseUnit;
  /** In the order entered; at least one. */
  ingredients: ProductIngredientInfo[];
  brand: string | null;
  /** By name; at least one. */
  categories: NamedRef[];
}

/** What engineers see when picking a product: never prices. */
export interface CatalogProduct extends ProductInfo {
  /** In the greenhouse of the lot being logged. */
  stock: number;
}

/** OUT: zero or negative stock. LOW: below the minimum. */
export type StockStatus = 'OK' | 'LOW' | 'OUT';

export interface GreenhouseRef {
  id: string;
  name: string;
}

/** A product's stock in one greenhouse. */
export interface GreenhouseStock {
  greenhouse: GreenhouseRef;
  stock: number;
  minStock: number;
  status: StockStatus;
  /** Day of its first movement of any kind in this greenhouse; null while it has none. */
  startDate: string | null;
  /**
   * Day of its initial count there (go-live, PLAN §14). Applications before
   * it don't touch stock and entries or adjustments can't go before it. Null
   * when the product was not counted there.
   */
  initialDate: string | null;
}

export interface AdminProduct extends ProductInfo {
  active: boolean;
  /** Weighted average of the INITIAL and ENTRY prices of all greenhouses, per product unit. */
  averageCost: number | null;
  /** One per greenhouse, in the order of `AdminProducts.greenhouses`. */
  greenhouses: GreenhouseStock[];
}

export interface AdminCategory {
  id: string;
  name: string;
  active: boolean;
  productCount: number;
}

export interface AdminIngredient {
  id: string;
  name: string;
  active: boolean;
  productCount: number;
}

export interface AdminProducts {
  greenhouses: GreenhouseRef[];
  /** By name. */
  products: AdminProduct[];
  /** By name. */
  ingredients: AdminIngredient[];
  categories: AdminCategory[];
}

export interface ProductMovement {
  id: string;
  date: string;
  type: StockMovementType;
  quantity: number;
  unitCost: number | null;
  greenhouse: GreenhouseRef;
  /** Stock of its greenhouse right after this movement. */
  balance: number;
  reason: string | null;
  user: { id: string; displayName: string };
  /** APPLICATION only: where it was used. */
  log: {
    id: string;
    name: string;
    lot: { number: number; greenhouse: string };
  } | null;
  /** TRANSFER only: both greenhouses; its two movements share the id. */
  transfer: { id: string; from: GreenhouseRef; to: GreenhouseRef } | null;
  createdAt: Date;
}

export interface ProductDetail extends AdminProduct {
  /** Newest first; only those of the user's greenhouses. */
  movements: ProductMovement[];
  /** Every greenhouse: a transfer may go to one the user doesn't see (PLAN §4). */
  transferDestinations: GreenhouseRef[];
}

/** One product of an application as the log sends it. */
export interface AppliedProductInput {
  productId: string;
  dose: number | null;
  doseUnit: DoseUnit | null;
  method: ApplicationMethod | null;
}

/** The ActionLogProduct row to create, with its stock movement when it uses stock. */
export interface AppliedProductRow {
  productId: string;
  product: string;
  dose: number | null;
  doseUnit: DoseUnit | null;
  method: ApplicationMethod | null;
  movement: { quantity: number } | null;
}

/** Per product and greenhouse, keyed by `stockKey`. */
export interface StockFigures {
  stock: ReadonlyMap<string, number>;
  minimums: ReadonlyMap<string, number>;
  starts: ReadonlyMap<string, string>;
  initials: ReadonlyMap<string, string>;
}

const productSelect = {
  id: true,
  name: true,
  unit: true,
  brand: true,
  active: true,
  ingredients: {
    orderBy: { order: 'asc' },
    select: {
      concentration: true,
      concentrationUnit: true,
      ingredient: { select: { id: true, name: true } },
    },
  },
  categories: {
    orderBy: { category: { name: 'asc' } },
    select: { category: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

/** A flat list: a product with several ingredients or categories can't sit in one group. */
const productOrder = { name: 'asc' } satisfies Prisma.ProductOrderByWithRelationInput;

export function productInfo({
  ingredients,
  categories,
  active: _active,
  ...row
}: ProductRow): ProductInfo {
  return {
    ...row,
    ingredients: ingredients.map(({ ingredient, ...concentration }) => ({
      ...ingredient,
      ...concentration,
    })),
    categories: categories.map(({ category }) => category),
  };
}

/** Nested writes for a product's composition, keeping the order given. */
function compositionData(
  ingredients: {
    ingredientId: string;
    concentration: number | null;
    concentrationUnit: ConcentrationUnit | null;
  }[],
) {
  return ingredients.map((row, order) => ({ ...row, order }));
}

const INGREDIENT_TAKEN = 'Ya existe un ingrediente activo con ese nombre';

const UNIT_KIND: Record<DoseUnit, string> = {
  L: 'volumen (L o ml)',
  ML: 'volumen (L o ml)',
  KG: 'peso (kg, g o mg)',
  G: 'peso (kg, g o mg)',
  MG: 'peso (kg, g o mg)',
};

/**
 * Product catalog and stock ledger (PLAN §14). Stock is the sum of a product's
 * movements in each greenhouse; nothing else stores it. Prices are global.
 */
@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Active products for the application form, with their stock in the lot's greenhouse. */
  async catalog(lotId: string, user: AuthUser): Promise<CatalogProduct[]> {
    const lot = await this.prisma.lot.findUnique({
      where: { id: lotId },
      select: { greenhouseId: true },
    });
    if (!lot) throw new NotFoundException('El lote no existe');
    return this.greenhouseCatalog(lot.greenhouseId, user);
  }

  /** Active products with their stock in one greenhouse. */
  async greenhouseCatalog(
    greenhouseId: string,
    user: AuthUser,
  ): Promise<CatalogProduct[]> {
    assertGreenhouse(user, greenhouseId);
    const products = await this.prisma.product.findMany({
      where: { active: true },
      orderBy: productOrder,
      select: productSelect,
    });
    const stock = await this.stockByKey(
      products.map((p) => p.id),
      greenhouseId,
    );
    return products.map((row) => ({
      ...productInfo(row),
      stock: stock.get(stockKey(row.id, greenhouseId)) ?? 0,
    }));
  }

  /** Stock only in the user's greenhouses (PLAN §4); the catalog is shared. */
  async adminList(user: AuthUser): Promise<AdminProducts> {
    const [products, ingredients, categories, greenhouses] = await Promise.all([
      this.prisma.product.findMany({
        orderBy: productOrder,
        select: productSelect,
      }),
      this.prisma.activeIngredient.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          active: true,
          _count: { select: { products: true } },
        },
      }),
      this.prisma.productCategory.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          active: true,
          _count: { select: { products: true } },
        },
      }),
      this.greenhouses(user),
    ]);
    const ids = products.map((p) => p.id);
    const [figures, costs] = await Promise.all([
      this.figures(ids),
      this.averageCosts(ids),
    ]);
    return {
      greenhouses,
      products: products.map((row) => ({
        ...productInfo(row),
        active: row.active,
        averageCost: costs.get(row.id) ?? null,
        greenhouses: greenhouseStocks(row.id, greenhouses, figures),
      })),
      ingredients: ingredients.map(({ _count, ...ingredient }) => ({
        ...ingredient,
        productCount: _count.products,
      })),
      categories: categories.map(({ _count, ...category }) => ({
        ...category,
        productCount: _count.products,
      })),
    };
  }

  async detail(id: string, user: AuthUser): Promise<ProductDetail> {
    const row = await this.prisma.product.findUnique({
      where: { id },
      select: productSelect,
    });
    if (!row) throw new NotFoundException('El producto no existe');

    const [movements, greenhouses, figures] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where: { productId: id },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          date: true,
          type: true,
          quantity: true,
          unitCost: true,
          reason: true,
          transferId: true,
          createdAt: true,
          greenhouse: { select: { id: true, name: true } },
          user: { select: { id: true, displayName: true } },
          actionLogProduct: {
            select: {
              actionLog: {
                select: {
                  id: true,
                  name: true,
                  cycle: {
                    select: {
                      lot: {
                        select: {
                          number: true,
                          greenhouse: { select: { name: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.greenhouses(),
      this.figures([id]),
    ]);
    const visible = greenhouses.filter((g) => canSeeGreenhouse(user, g.id));

    // Both greenhouses of each transfer: it leaves the negative one.
    const transfers = new Map<string, { from?: GreenhouseRef; to?: GreenhouseRef }>();
    for (const m of movements) {
      if (!m.transferId) continue;
      const ends = transfers.get(m.transferId) ?? {};
      ends[m.quantity < 0 ? 'from' : 'to'] = m.greenhouse;
      transfers.set(m.transferId, ends);
    }

    // Each greenhouse keeps its own running balance.
    const balances = new Map<string, number>();
    const ledger: ProductMovement[] = movements.map(
      ({ actionLogProduct, transferId, ...movement }) => {
        const balance = round(
          (balances.get(movement.greenhouse.id) ?? 0) + movement.quantity,
        );
        balances.set(movement.greenhouse.id, balance);
        const log = actionLogProduct?.actionLog;
        const ends = transferId ? transfers.get(transferId) : undefined;
        return {
          ...movement,
          date: fromDbDate(movement.date),
          balance,
          log: log
            ? {
                id: log.id,
                name: log.name,
                lot: {
                  number: log.cycle.lot.number,
                  greenhouse: log.cycle.lot.greenhouse.name,
                },
              }
            : null,
          transfer:
            transferId && ends?.from && ends.to
              ? { id: transferId, from: ends.from, to: ends.to }
              : null,
        };
      },
    );

    return {
      ...productInfo(row),
      active: row.active,
      averageCost: averageCost(movements),
      greenhouses: greenhouseStocks(id, visible, figures),
      movements: ledger
        .filter((m) => canSeeGreenhouse(user, m.greenhouse.id))
        .reverse(),
      transferDestinations: greenhouses,
    };
  }

  async create(body: CreateProduct, user: AuthUser): Promise<ProductDetail> {
    await this.assertIngredients(body.ingredients.map((i) => i.ingredientId));
    await this.assertCategories(body.categoryIds);
    await this.assertGreenhouses(
      body.minimums.map((m) => m.greenhouseId),
      user,
    );
    const product = await this.uniqueName(() =>
      this.prisma.product.create({
        data: {
          name: body.name,
          brand: body.brand,
          unit: body.unit,
          ingredients: { create: compositionData(body.ingredients) },
          categories: {
            create: body.categoryIds.map((categoryId) => ({ categoryId })),
          },
          minimums: { create: body.minimums },
        },
      }),
    );
    return this.detail(product.id, user);
  }

  async update(
    id: string,
    body: UpdateProduct,
    user: AuthUser,
  ): Promise<ProductDetail> {
    const current = await this.prisma.product.findUnique({
      where: { id },
      select: {
        ingredients: { select: { ingredientId: true } },
        categories: { select: { categoryId: true } },
      },
    });
    if (!current) throw new NotFoundException('El producto no existe');
    const { minimums = [], ingredients, categoryIds, ...fields } = body;
    // Its current ones stay valid even if they were deactivated since.
    if (ingredients) {
      await this.assertIngredients(
        ingredients.map((i) => i.ingredientId),
        new Set(current.ingredients.map((i) => i.ingredientId)),
      );
    }
    if (categoryIds) {
      await this.assertCategories(
        categoryIds,
        new Set(current.categories.map((c) => c.categoryId)),
      );
    }
    await this.assertGreenhouses(
      minimums.map((m) => m.greenhouseId),
      user,
    );
    const data: Prisma.ProductUpdateInput = {
      ...fields,
      ...(ingredients && {
        ingredients: { deleteMany: {}, create: compositionData(ingredients) },
      }),
      ...(categoryIds && {
        categories: {
          deleteMany: {},
          create: categoryIds.map((categoryId) => ({ categoryId })),
        },
      }),
    };
    await this.uniqueName(() =>
      this.prisma.$transaction([
        this.prisma.product.update({ where: { id }, data }),
        ...minimums.map(({ greenhouseId, minStock }) =>
          this.prisma.productGreenhouse.upsert({
            where: { productId_greenhouseId: { productId: id, greenhouseId } },
            update: { minStock },
            create: { productId: id, greenhouseId, minStock },
          }),
        ),
      ]),
    );
    return this.detail(id, user);
  }

  async addEntry(
    id: string,
    body: StockEntry,
    user: AuthUser,
  ): Promise<ProductDetail> {
    assertGreenhouse(user, body.greenhouseId);
    await this.assertMovementDate(id, body.greenhouseId, body.date);
    await this.prisma.stockMovement.create({
      data: {
        productId: id,
        greenhouseId: body.greenhouseId,
        type: StockMovementType.ENTRY,
        date: toDbDate(body.date),
        quantity: body.quantity,
        unitCost: body.unitCost,
        userId: user.id,
      },
    });
    return this.detail(id, user);
  }

  /** Stores the difference between the counted stock and the app's stock in that greenhouse. */
  async adjust(
    id: string,
    body: StockAdjustment,
    user: AuthUser,
  ): Promise<ProductDetail> {
    assertGreenhouse(user, body.greenhouseId);
    await this.assertMovementDate(id, body.greenhouseId, body.date);
    const stock =
      (await this.stockByKey([id], body.greenhouseId)).get(
        stockKey(id, body.greenhouseId),
      ) ?? 0;
    const quantity = round(body.counted - stock);
    if (quantity === 0) {
      throw new BadRequestException(
        'El stock contado es igual al de la app; no hay nada que ajustar',
      );
    }
    await this.prisma.stockMovement.create({
      data: {
        productId: id,
        greenhouseId: body.greenhouseId,
        type: StockMovementType.ADJUSTMENT,
        date: toDbDate(body.date),
        quantity,
        reason: body.reason,
        userId: user.id,
      },
    });
    return this.detail(id, user);
  }

  /**
   * Moves stock between greenhouses: one movement out of the origin and one
   * into the destination, same day and same id. It has no price, so costs
   * don't change (prices are global). Engineers send from their greenhouses
   * to any other (PLAN §4).
   */
  async transfer(
    id: string,
    body: StockTransfer,
    user: AuthUser,
  ): Promise<ProductDetail> {
    const { fromGreenhouseId: from, toGreenhouseId: to, date } = body;
    assertGreenhouse(user, from);
    await this.assertMovementDate(id, from, date);
    await this.assertMovementDate(id, to, date);
    // What there was that day and what there is now: neither can go below 0.
    const available = Math.min(
      await this.stockIn(id, from, date),
      await this.stockIn(id, from),
    );
    if (body.quantity > available) {
      const { unit } = await this.assertProduct(id);
      throw new BadRequestException(
        available > 0
          ? `En el invernadero de origen solo hay ${available.toLocaleString('es-PE')} ${UNIT_SYMBOLS[unit]}; no se puede transferir más`
          : 'En el invernadero de origen no hay stock para transferir',
      );
    }
    const shared = {
      productId: id,
      type: StockMovementType.TRANSFER,
      date: toDbDate(date),
      reason: body.reason,
      transferId: randomUUID(),
      userId: user.id,
    };
    await this.prisma.stockMovement.createMany({
      data: [
        { ...shared, greenhouseId: from, quantity: -body.quantity },
        { ...shared, greenhouseId: to, quantity: body.quantity },
      ],
    });
    return this.detail(id, user);
  }

  /**
   * Removes both movements of a transfer, so each greenhouse goes back to its
   * stock without it. Only from the origin's side, like sending it.
   */
  async voidTransfer(
    id: string,
    transferId: string,
    user: AuthUser,
  ): Promise<ProductDetail> {
    const where = {
      productId: id,
      transferId,
      type: StockMovementType.TRANSFER,
    };
    const origin = await this.prisma.stockMovement.findFirst({
      where: { ...where, quantity: { lt: 0 } },
      select: { greenhouseId: true },
    });
    if (!origin) throw new NotFoundException('La transferencia no existe');
    assertGreenhouse(user, origin.greenhouseId);
    const { count } = await this.prisma.stockMovement.deleteMany({ where });
    if (!count) throw new NotFoundException('La transferencia no existe');
    return this.detail(id, user);
  }

  async createIngredient(
    body: CreateIngredient,
    user: AuthUser,
  ): Promise<AdminProducts> {
    await this.uniqueName(
      () => this.prisma.activeIngredient.create({ data: body }),
      INGREDIENT_TAKEN,
    );
    return this.adminList(user);
  }

  async updateIngredient(
    id: string,
    body: UpdateIngredient,
    user: AuthUser,
  ): Promise<AdminProducts> {
    const ingredient = await this.prisma.activeIngredient.findUnique({
      where: { id },
    });
    if (!ingredient)
      throw new NotFoundException('El ingrediente activo no existe');
    await this.uniqueName(
      () => this.prisma.activeIngredient.update({ where: { id }, data: body }),
      INGREDIENT_TAKEN,
    );
    return this.adminList(user);
  }

  async createCategory(
    { name }: CreateCategory,
    user: AuthUser,
  ): Promise<AdminProducts> {
    await this.uniqueName(
      () => this.prisma.productCategory.create({ data: { name } }),
      'Ya existe una categoría con ese nombre',
    );
    return this.adminList(user);
  }

  async updateCategory(
    id: string,
    body: UpdateCategory,
    user: AuthUser,
  ): Promise<AdminProducts> {
    await this.assertCategory(id);
    await this.uniqueName(
      () => this.prisma.productCategory.update({ where: { id }, data: body }),
      'Ya existe una categoría con ese nombre',
    );
    return this.adminList(user);
  }

  /**
   * Checks the products of an application in `greenhouseId` (its lot's) and
   * works out what each one takes from that greenhouse's stock. `allowed` are
   * products already on the log, kept even if they were deactivated since. No
   * movement when there is no dose, or when the log is dated before the
   * product's initial count in that greenhouse (that use is already in it).
   * Otherwise it always takes stock, even below zero: a later entry evens it.
   */
  async applicationRows(
    inputs: AppliedProductInput[],
    date: string,
    greenhouseId: string,
    allowed: ReadonlySet<string> = new Set(),
  ): Promise<AppliedProductRow[]> {
    if (!inputs.length) return [];
    const ids = [...new Set(inputs.map((input) => input.productId))];
    const [products, initials] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, unit: true, active: true },
      }),
      this.firstDates(ids, StockMovementType.INITIAL, greenhouseId),
    ]);
    const byId = new Map(products.map((product) => [product.id, product]));

    return inputs.map((input) => {
      const product = byId.get(input.productId);
      if (!product || (!product.active && !allowed.has(product.id))) {
        throw new BadRequestException(
          'El producto no existe o ya no está disponible',
        );
      }
      if (input.doseUnit && !sameKind(input.doseUnit, product.unit)) {
        throw new BadRequestException(
          `La cantidad de ${product.name} debe estar en ${UNIT_KIND[product.unit]}`,
        );
      }
      const takesStock =
        input.dose !== null &&
        input.doseUnit !== null &&
        usesStock(date, initials.get(stockKey(product.id, greenhouseId)));
      return {
        productId: product.id,
        product: product.name,
        dose: input.dose,
        doseUnit: input.doseUnit,
        method: input.method,
        movement: takesStock
          ? { quantity: -convert(input.dose!, input.doseUnit!, product.unit) }
          : null,
      };
    });
  }

  /** All of them, or only the user's when given. */
  private greenhouses(user?: AuthUser): Promise<GreenhouseRef[]> {
    return this.prisma.greenhouse.findMany({
      where: user ? { id: greenhouseFilter(user) } : undefined,
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  private async figures(ids: string[]): Promise<StockFigures> {
    const [stock, minimums, starts, initials] = await Promise.all([
      this.stockByKey(ids),
      this.prisma.productGreenhouse.findMany({
        where: { productId: { in: ids } },
      }),
      this.firstDates(ids),
      this.firstDates(ids, StockMovementType.INITIAL),
    ]);
    return {
      stock,
      minimums: new Map(
        minimums.map((m) => [
          stockKey(m.productId, m.greenhouseId),
          m.minStock,
        ]),
      ),
      starts,
      initials,
    };
  }

  /** Current stock and unit of each product in one greenhouse. */
  async stockAndUnits(
    ids: string[],
    greenhouseId: string,
  ): Promise<Map<string, { unit: DoseUnit; stock: number }>> {
    const [products, stock] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, unit: true },
      }),
      this.stockByKey(ids, greenhouseId),
    ]);
    return new Map(
      products.map((p) => [
        p.id,
        { unit: p.unit, stock: stock.get(stockKey(p.id, greenhouseId)) ?? 0 },
      ]),
    );
  }

  /** Stock per product and greenhouse (only `greenhouseId` when given). */
  private async stockByKey(
    ids: string[],
    greenhouseId?: string,
  ): Promise<Map<string, number>> {
    const sums = await this.prisma.stockMovement.groupBy({
      by: ['productId', 'greenhouseId'],
      where: { productId: { in: ids }, greenhouseId },
      _sum: { quantity: true },
    });
    return new Map(
      sums.map((sum) => [
        stockKey(sum.productId, sum.greenhouseId),
        round(sum._sum.quantity ?? 0),
      ]),
    );
  }

  /** A product's stock in one greenhouse, up to `date` (inclusive) when given. */
  private async stockIn(
    id: string,
    greenhouseId: string,
    date?: string,
  ): Promise<number> {
    const sum = await this.prisma.stockMovement.aggregate({
      where: {
        productId: id,
        greenhouseId,
        date: date ? { lte: toDbDate(date) } : undefined,
      },
      _sum: { quantity: true },
    });
    return round(sum._sum.quantity ?? 0);
  }

  private async averageCosts(
    ids: string[],
  ): Promise<Map<string, number | null>> {
    const entries = await this.prisma.stockMovement.findMany({
      where: { productId: { in: ids }, unitCost: { not: null } },
      select: { productId: true, type: true, quantity: true, unitCost: true },
    });
    const grouped = new Map<string, typeof entries>();
    for (const entry of entries) {
      grouped.set(entry.productId, [
        ...(grouped.get(entry.productId) ?? []),
        entry,
      ]);
    }
    return new Map([...grouped].map(([id, rows]) => [id, averageCost(rows)]));
  }

  /** Earliest movement (of `type`, when given) of each product in each greenhouse. */
  private async firstDates(
    ids: string[],
    type?: StockMovementType,
    greenhouseId?: string,
  ): Promise<Map<string, string>> {
    const firsts = await this.prisma.stockMovement.groupBy({
      by: ['productId', 'greenhouseId'],
      where: { productId: { in: ids }, greenhouseId, type },
      _min: { date: true },
    });
    return new Map(
      firsts.map((m) => [
        stockKey(m.productId, m.greenhouseId),
        fromDbDate(m._min.date!),
      ]),
    );
  }

  private async assertProduct(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('El producto no existe');
    return product;
  }

  /** All must exist and be active, except those in `allowed` (already on the product). */
  private async assertIngredients(
    ids: string[],
    allowed: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const found = await this.prisma.activeIngredient.findMany({
      where: { id: { in: ids } },
      select: { id: true, active: true },
    });
    if (!usable(ids, found, allowed)) {
      throw new NotFoundException('El ingrediente activo no existe');
    }
  }

  /** All must exist and be active, except those in `allowed` (already on the product). */
  private async assertCategories(
    ids: string[],
    allowed: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const found = await this.prisma.productCategory.findMany({
      where: { id: { in: ids } },
      select: { id: true, active: true },
    });
    if (!usable(ids, found, allowed)) {
      throw new NotFoundException('La categoría no existe');
    }
  }

  private async assertCategory(id: string): Promise<void> {
    const category = await this.prisma.productCategory.findUnique({
      where: { id },
    });
    if (!category) throw new NotFoundException('La categoría no existe');
  }

  /** They exist, and are the user's when given (minimums, PLAN §4). */
  private async assertGreenhouses(
    ids: string[],
    user?: AuthUser,
  ): Promise<void> {
    if (user) ids.forEach((id) => assertGreenhouse(user, id));
    if (!ids.length) return;
    const found = await this.prisma.greenhouse.count({
      where: { id: { in: ids } },
    });
    if (found !== new Set(ids).size) {
      throw new NotFoundException('El invernadero no existe');
    }
  }

  /** Entries and adjustments go between the initial count in that greenhouse (if any) and today. */
  private async assertMovementDate(
    id: string,
    greenhouseId: string,
    date: string,
  ): Promise<void> {
    await this.assertProduct(id);
    await this.assertGreenhouses([greenhouseId]);
    this.assertNotFuture(date);
    const initial = (
      await this.firstDates([id], StockMovementType.INITIAL, greenhouseId)
    ).get(stockKey(id, greenhouseId));
    if (initial && date < initial) {
      throw new BadRequestException(
        `La fecha es anterior al inventario inicial de este invernadero (${initial})`,
      );
    }
  }

  private assertNotFuture(date: string): void {
    if (date > todayInPeru()) {
      throw new BadRequestException('La fecha no puede ser posterior a hoy');
    }
  }

  private async uniqueName<T>(
    write: () => Promise<T>,
    message = 'Ya existe un producto con ese nombre',
  ): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(message);
      }
      throw error;
    }
  }
}

const UNIT_SYMBOLS: Partial<Record<DoseUnit, string>> = {
  L: 'L',
  KG: 'kg',
  G: 'g',
};

/**
 * Whether every id was found, and is active or already allowed (an existing
 * product keeps a reference that was deactivated since).
 */
export function usable(
  ids: string[],
  found: { id: string; active: boolean }[],
  allowed: ReadonlySet<string>,
): boolean {
  const byId = new Map(found.map((row) => [row.id, row]));
  return ids.every((id) => {
    const row = byId.get(id);
    return row !== undefined && (row.active || allowed.has(id));
  });
}

export function stockKey(productId: string, greenhouseId: string): string {
  return `${productId}:${greenhouseId}`;
}

/**
 * Whether an application on `date` takes stock: always, except before the
 * product's initial count in that greenhouse, whose figure already includes
 * that use. Stock may go below zero until the entry is registered.
 */
export function usesStock(date: string, initial: string | undefined): boolean {
  return initial === undefined || date >= initial;
}

/** A product's stock in every greenhouse, with 0 where it has no movements. */
export function greenhouseStocks(
  productId: string,
  greenhouses: GreenhouseRef[],
  { stock, minimums, starts, initials }: StockFigures,
): GreenhouseStock[] {
  return greenhouses.map((greenhouse) => {
    const key = stockKey(productId, greenhouse.id);
    const amount = stock.get(key) ?? 0;
    const minStock = minimums.get(key) ?? 0;
    return {
      greenhouse,
      stock: amount,
      minStock,
      status: stockStatus(amount, minStock),
      startDate: starts.get(key) ?? null,
      initialDate: initials.get(key) ?? null,
    };
  });
}

export function stockStatus(stock: number, minStock: number): StockStatus {
  if (stock <= 0) return 'OUT';
  if (stock < minStock) return 'LOW';
  return 'OK';
}

/**
 * Weighted by quantity, across all greenhouses (prices are global). Entries
 * with no quantity (an initial count of 0) still count, as a plain average, so
 * the product always has a price.
 */
export function averageCost(
  movements: {
    type: StockMovementType;
    quantity: number;
    unitCost: number | null;
  }[],
): number | null {
  const priced = movements.filter(
    (m): m is typeof m & { unitCost: number } =>
      m.unitCost !== null &&
      (m.type === StockMovementType.INITIAL ||
        m.type === StockMovementType.ENTRY),
  );
  if (!priced.length) return null;
  const quantity = priced.reduce((sum, m) => sum + m.quantity, 0);
  if (quantity <= 0) {
    return round(
      priced.reduce((sum, m) => sum + m.unitCost, 0) / priced.length,
      4,
    );
  }
  return round(
    priced.reduce((sum, m) => sum + m.quantity * m.unitCost, 0) / quantity,
    4,
  );
}
