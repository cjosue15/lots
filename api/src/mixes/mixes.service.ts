import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DetailType,
  DoseUnit,
  Prisma,
  StockMovementType,
} from '../generated/prisma/client.js';
import { canChange } from '../action-logs/action-log.response.js';
import type { AuthUser } from '../auth/auth-user.js';
import { assertGreenhouse } from '../auth/greenhouse-scope.js';
import { fromDbDate, todayInPeru, toDbDate } from '../common/peru-date.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  type AppliedProductRow,
  type CatalogProduct,
  ProductsService,
} from '../products/products.service.js';
import {
  mixSelect,
  type MixResponse,
  toMixResponse,
  usesInForce,
} from './mix.response.js';
import type { CreateMix, UpdateMix } from './mixes.schemas.js';

/** Mixes are prepared by weight (PLAN §15): liquid fertilizers stay out. */
const WEIGHT_UNITS: DoseUnit[] = [DoseUnit.KG, DoseUnit.G];

const HAS_APPLICATIONS =
  'El cilindro ya se usó en aplicaciones; anúlalas primero para cambiarlo';
const DISCARDED =
  'Ya se descartó el resto del cilindro; no se puede cambiar ni anular';
export const DISABLED =
  'La fertilización con cilindros todavía no está activa; pide al administrador que active la acción';

/** How many closed fillings the cylinders screen shows. */
const PREVIOUS_LIMIT = 30;

/** A greenhouse's cylinders, for its screen (PLAN §15). */
export interface GreenhouseCylinders {
  /** False while the MIX_APPLICATION action is off in Plantilla (preview). */
  enabled: boolean;
  greenhouse: { id: string; name: string; cylinders: number };
  /** 1 to `greenhouse.cylinders`, with its current filling; empty when it has nothing left. */
  cylinders: { number: number; mix: MixResponse | null }[];
  /** Used up, discarded, voided or refilled fillings, newest first. */
  previous: MixResponse[];
  /** Active lots with an active cycle: those an application can water. */
  lots: { id: string; number: number; cycleId: string; startDate: string }[];
}

/** A mix with its greenhouse, for the edit form. */
export interface MixDetail extends MixResponse {
  greenhouse: { id: string; name: string; cylinders: number };
}

/** One product of a mix as it is sent. */
interface MixProductInput {
  productId: string;
  kilos: number;
}

/**
 * Cylinder fillings for «Fertilización» (PLAN §15): products of the forMixes
 * category mixed in a greenhouse cylinder. Their kilos leave the greenhouse's
 * stock on the filling's date; applications then only take liters of it.
 *
 * A cylinder's current filling is its newest one not voided. It can be filled
 * again once that one has nothing left.
 */
@Injectable()
export class MixesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async cylinders(
    greenhouseId: string,
    user: AuthUser,
  ): Promise<GreenhouseCylinders> {
    const greenhouse = await this.greenhouse(greenhouseId, user);
    const [enabled, rows, lots] = await Promise.all([
      this.enabled(),
      this.prisma.mix.findMany({
        where: { greenhouseId },
        orderBy: { createdAt: 'desc' },
        select: mixSelect,
      }),
      this.prisma.lot.findMany({
        where: {
          greenhouseId,
          active: true,
          cycles: { some: { status: 'ACTIVE' } },
        },
        orderBy: { number: 'asc' },
        select: {
          id: true,
          number: true,
          cycles: {
            where: { status: 'ACTIVE' },
            select: { id: true, startDate: true },
          },
        },
      }),
    ]);
    const mixes = rows.map((row) => toMixResponse(row, user));

    const current = new Map<number, MixResponse>();
    for (const mix of mixes) {
      if (!mix.voided && !current.has(mix.cylinder)) {
        current.set(mix.cylinder, mix);
      }
    }
    const shown = new Set(
      [...current.values()]
        .filter((mix) => mix.remainingLiters > 0)
        .map((mix) => mix.id),
    );
    return {
      enabled,
      greenhouse,
      cylinders: Array.from({ length: greenhouse.cylinders }, (_, i) => {
        const mix = current.get(i + 1);
        return { number: i + 1, mix: mix && shown.has(mix.id) ? mix : null };
      }),
      previous: mixes
        .filter((mix) => !shown.has(mix.id))
        .slice(0, PREVIOUS_LIMIT),
      lots: lots.map((lot) => ({
        id: lot.id,
        number: lot.number,
        cycleId: lot.cycles[0].id,
        startDate: fromDbDate(lot.cycles[0].startDate),
      })),
    };
  }

  async findOne(id: string, user: AuthUser): Promise<MixDetail> {
    const row = await this.prisma.mix.findUnique({
      where: { id },
      select: {
        ...mixSelect,
        greenhouse: { select: { id: true, name: true, cylinders: true } },
      },
    });
    if (!row) throw new NotFoundException('El llenado no existe');
    assertGreenhouse(user, row.greenhouse.id);
    return { ...toMixResponse(row, user), greenhouse: row.greenhouse };
  }

  /** Products a mix can take, with their stock in the greenhouse. */
  async catalog(
    greenhouseId: string,
    user: AuthUser,
  ): Promise<CatalogProduct[]> {
    const [products, categories] = await Promise.all([
      this.products.greenhouseCatalog(greenhouseId, user),
      this.prisma.productCategory.findMany({
        where: { forMixes: true },
        select: { id: true },
      }),
    ]);
    const forMixes = new Set(categories.map((c) => c.id));
    return products.filter(
      (p) =>
        WEIGHT_UNITS.includes(p.unit) &&
        p.categories.some((c) => forMixes.has(c.id)),
    );
  }

  /** «Llenar»: only an empty cylinder, its current filling used up or discarded. */
  async create(
    greenhouseId: string,
    body: CreateMix,
    user: AuthUser,
  ): Promise<MixResponse> {
    const greenhouse = await this.greenhouse(greenhouseId, user);
    if (body.cylinder > greenhouse.cylinders) {
      throw new BadRequestException(
        `${greenhouse.name} tiene ${greenhouse.cylinders} cilindros`,
      );
    }
    if (!(await this.enabled())) throw new ConflictException(DISABLED);

    const date = body.date ?? todayInPeru();
    assertNotFuture(date);
    const rows = await this.rows(body.products, date, greenhouseId);

    const row = await this.prisma.$transaction(async (tx) => {
      // Two fillings of the same cylinder at once: the second waits and sees the first.
      await tx.$queryRaw`SELECT id FROM "Greenhouse" WHERE id = ${greenhouseId} FOR UPDATE`;
      const current = await tx.mix.findFirst({
        where: { greenhouseId, cylinder: body.cylinder, voidedAt: null },
        orderBy: { createdAt: 'desc' },
        select: mixSelect,
      });
      if (current) {
        if (toMixResponse(current, user).remainingLiters > 0) {
          throw new ConflictException(
            `Al cilindro ${body.cylinder} todavía le queda mezcla; úsala o descarta el resto antes de llenarlo`,
          );
        }
        const previous = fromDbDate(current.date);
        if (date < previous) {
          throw new BadRequestException(
            `El cilindro ${body.cylinder} se llenó el ${previous}; el nuevo llenado no puede ser anterior`,
          );
        }
      }
      return tx.mix.create({
        data: {
          greenhouseId,
          cylinder: body.cylinder,
          date: toDbDate(date),
          waterLiters: body.waterLiters,
          notes: body.notes ?? null,
          userId: user.id,
          products: {
            create: rows.map((r, order) =>
              productCreate(r, order, date, user.id, greenhouseId),
            ),
          },
        },
        select: mixSelect,
      });
    });
    return toMixResponse(row, user);
  }

  /** Only while it has no applications in force: they took liters of what it was. */
  async update(
    id: string,
    body: UpdateMix,
    user: AuthUser,
  ): Promise<MixResponse> {
    const mix = await this.changeable(id, user);
    const { greenhouseId } = mix;

    const date = body.date ?? fromDbDate(mix.date);
    if (body.date !== undefined) assertNotFuture(date);
    // A new date moves the stock movements, so the products are written again.
    const inputs =
      body.products ??
      (body.date !== undefined && date !== fromDbDate(mix.date)
        ? mix.products.map((p) => ({ productId: p.productId, kilos: p.kilos }))
        : null);
    const rows = inputs
      ? await this.rows(
          inputs,
          date,
          greenhouseId,
          new Set(mix.products.map((p) => p.productId)),
        )
      : null;

    try {
      const row = await this.prisma.mix.update({
        // Guards against an application or a void that came in since it was read.
        where: {
          id,
          voidedAt: null,
          discardedAt: null,
          uses: { none: usesInForce },
        },
        data: {
          date: toDbDate(date),
          waterLiters: body.waterLiters,
          notes: body.notes === undefined ? undefined : (body.notes ?? null),
          products: rows
            ? {
                deleteMany: {},
                create: rows.map((r, order) =>
                  productCreate(r, order, date, user.id, greenhouseId),
                ),
              }
            : undefined,
        },
        select: mixSelect,
      });
      return toMixResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, HAS_APPLICATIONS);
    }
  }

  /**
   * «Descartar resto»: what was left was thrown away and the cylinder is
   * empty. Its author or an admin, like editing; the kilos already left stock.
   */
  async discard(id: string, user: AuthUser): Promise<MixResponse> {
    const mix = await this.prisma.mix.findUnique({
      where: { id },
      select: mixSelect,
    });
    if (!mix) throw new NotFoundException('El llenado no existe');
    assertGreenhouse(user, mix.greenhouseId);
    if (!canChange(mix.user.id, user)) {
      throw new ForbiddenException(
        'Solo puedes descartar el resto de tus propios llenados',
      );
    }
    if (mix.voidedAt) throw new ConflictException('El llenado está anulado');
    if (mix.discardedAt)
      throw new ConflictException('El resto del cilindro ya se descartó');
    if (toMixResponse(mix, user).remainingLiters <= 0) {
      throw new ConflictException(
        'El cilindro ya se usó completo; no queda nada por descartar',
      );
    }

    try {
      const row = await this.prisma.mix.update({
        where: { id, voidedAt: null, discardedAt: null },
        data: { discardedAt: new Date(), discardedById: user.id },
        select: mixSelect,
      });
      return toMixResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, 'El resto del cilindro ya se descartó');
    }
  }

  /**
   * Voids a filling (like a log, PLAN §9): it stays, crossed out, and its
   * kilos go back to stock. Only while it has no applications in force.
   */
  async void(id: string, reason: string, user: AuthUser): Promise<MixResponse> {
    await this.changeable(id, user);
    try {
      const [, row] = await this.prisma.$transaction([
        this.prisma.stockMovement.deleteMany({
          where: { mixProduct: { mixId: id } },
        }),
        this.prisma.mix.update({
          where: {
            id,
            voidedAt: null,
            discardedAt: null,
            uses: { none: usesInForce },
          },
          data: {
            voidedAt: new Date(),
            voidedById: user.id,
            voidReason: reason,
          },
          select: mixSelect,
        }),
      ]);
      return toMixResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, HAS_APPLICATIONS);
    }
  }

  /** Whether «Fertilización» is on in Plantilla; cylinders are only for it. */
  async enabled(): Promise<boolean> {
    const action = await this.prisma.action.findFirst({
      where: { detailType: DetailType.MIX_APPLICATION, active: true },
      select: { id: true },
    });
    return action !== null;
  }

  private async greenhouse(greenhouseId: string, user: AuthUser) {
    const greenhouse = await this.prisma.greenhouse.findUnique({
      where: { id: greenhouseId },
      select: { id: true, name: true, cylinders: true },
    });
    if (!greenhouse) throw new NotFoundException('El invernadero no existe');
    assertGreenhouse(user, greenhouse.id);
    return greenhouse;
  }

  /** A filling its author (or an admin) may still edit or void. */
  private async changeable(id: string, user: AuthUser) {
    const mix = await this.prisma.mix.findUnique({
      where: { id },
      select: {
        greenhouseId: true,
        userId: true,
        date: true,
        voidedAt: true,
        discardedAt: true,
        products: {
          orderBy: { order: 'asc' },
          select: { productId: true, kilos: true },
        },
        _count: { select: { uses: { where: usesInForce } } },
      },
    });
    if (!mix) throw new NotFoundException('El llenado no existe');
    assertGreenhouse(user, mix.greenhouseId);
    if (!canChange(mix.userId, user)) {
      throw new ForbiddenException('Solo puedes cambiar tus propios llenados');
    }
    if (mix.voidedAt) throw new ConflictException('El llenado está anulado');
    if (mix.discardedAt) throw new ConflictException(DISCARDED);
    if (mix._count.uses > 0) throw new ConflictException(HAS_APPLICATIONS);
    return mix;
  }

  /**
   * Checks each product is a forMixes one measured by weight, and works out
   * its stock movement like an application's (PLAN §14): it takes stock even
   * below zero, but not before the product's initial count in the greenhouse.
   */
  private async rows(
    inputs: MixProductInput[],
    date: string,
    greenhouseId: string,
    allowed: ReadonlySet<string> = new Set(),
  ): Promise<(AppliedProductRow & { kilos: number })[]> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: inputs.map((p) => p.productId) } },
      select: {
        id: true,
        name: true,
        unit: true,
        categories: {
          where: { category: { forMixes: true } },
          select: { categoryId: true },
        },
      },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const input of inputs) {
      const product = byId.get(input.productId);
      if (!product) continue; // applicationRows reports it.
      if (!product.categories.length) {
        throw new BadRequestException(
          `${product.name} no es de la categoría de los preparados`,
        );
      }
      if (!WEIGHT_UNITS.includes(product.unit)) {
        throw new BadRequestException(
          `${product.name} no se mide en peso; un preparado lleva kilos`,
        );
      }
    }
    const rows = await this.products.applicationRows(
      inputs.map((p) => ({
        productId: p.productId,
        dose: p.kilos,
        doseUnit: DoseUnit.KG,
        method: null,
      })),
      date,
      greenhouseId,
      allowed,
    );
    return rows.map((row, i) => ({ ...row, kilos: inputs[i].kilos }));
  }
}

/** MixProduct create data, with its MIX movement from the greenhouse when it takes stock. */
function productCreate(
  row: AppliedProductRow & { kilos: number },
  order: number,
  date: string,
  userId: string,
  greenhouseId: string,
): Prisma.MixProductCreateWithoutMixInput {
  return {
    order,
    kilos: row.kilos,
    product: { connect: { id: row.productId } },
    movement: row.movement
      ? {
          create: {
            type: StockMovementType.MIX,
            date: toDbDate(date),
            quantity: row.movement.quantity,
            product: { connect: { id: row.productId } },
            greenhouse: { connect: { id: greenhouseId } },
            user: { connect: { id: userId } },
          },
        }
      : undefined,
  };
}

function assertNotFuture(date: string): void {
  if (date > todayInPeru()) {
    throw new BadRequestException('La fecha no puede ser posterior a hoy');
  }
}

/** A guarded update that found nothing: someone changed it in between. */
export function notFoundAsConflict(error: unknown, message: string): unknown {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2025'
  ) {
    return new ConflictException(message);
  }
  return error;
}
