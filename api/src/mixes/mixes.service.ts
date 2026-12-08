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
import { mixSelect, type MixResponse, toMixResponse } from './mix.response.js';
import type { CreateMix, UpdateMix } from './mixes.schemas.js';

/** Mixes are prepared by weight (PLAN §15): liquid fertilizers stay out. */
const WEIGHT_UNITS: DoseUnit[] = [DoseUnit.KG, DoseUnit.G];

const HAS_APPLICATIONS =
  'El preparado ya tiene aplicaciones; anúlalas primero para cambiarlo';
const DISCARDED =
  'Ya se descartó el resto del preparado; no se puede cambiar ni anular';
const DISABLED =
  'La fertilización con preparados todavía no está activa; pide al administrador que active la acción';

export interface CycleMixes {
  /** False while the MIX_APPLICATION action is off in Plantilla (preview, PLAN §15). */
  enabled: boolean;
  /** Newest first, voided and discarded included, for the history. */
  mixes: MixResponse[];
}

/** A mix with where it belongs, for the edit form. */
export interface MixDetail extends MixResponse {
  lot: { id: string; number: number; greenhouse: { id: string; name: string } };
  cycle: {
    id: string;
    number: number;
    status: 'ACTIVE' | 'CLOSED';
    startDate: string;
    endDate: string | null;
  };
}

/** One product of a mix as it is sent. */
interface MixProductInput {
  productId: string;
  kilos: number;
}

/**
 * Mixes for «Fertilización» (PLAN §15): products of the forMixes category
 * mixed in water for one lot. Their kilos leave the lot's greenhouse stock
 * on the mix's date; applications then only take liters of the mix.
 */
@Injectable()
export class MixesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async list(cycleId: string, user: AuthUser): Promise<CycleMixes> {
    const cycle = await this.prisma.cycle.findUnique({
      where: { id: cycleId },
      select: { lot: { select: { greenhouseId: true } } },
    });
    if (!cycle) throw new NotFoundException('El ciclo no existe');
    assertGreenhouse(user, cycle.lot.greenhouseId);

    const [enabled, rows] = await Promise.all([
      this.enabled(),
      this.prisma.mix.findMany({
        where: { cycleId },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        select: mixSelect,
      }),
    ]);
    return { enabled, mixes: rows.map((row) => toMixResponse(row, user)) };
  }

  async findOne(id: string, user: AuthUser): Promise<MixDetail> {
    const row = await this.prisma.mix.findUnique({
      where: { id },
      select: {
        ...mixSelect,
        cycle: {
          select: {
            id: true,
            number: true,
            status: true,
            startDate: true,
            endDate: true,
            lot: {
              select: {
                id: true,
                number: true,
                greenhouse: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!row) throw new NotFoundException('El preparado no existe');
    const { lot, ...cycle } = row.cycle;
    assertGreenhouse(user, lot.greenhouse.id);
    return {
      ...toMixResponse(row, user),
      lot,
      cycle: {
        ...cycle,
        startDate: fromDbDate(cycle.startDate),
        endDate: cycle.endDate ? fromDbDate(cycle.endDate) : null,
      },
    };
  }

  /** Products a mix can take, with their stock in the lot's greenhouse. */
  async catalog(lotId: string, user: AuthUser): Promise<CatalogProduct[]> {
    const [products, categories] = await Promise.all([
      this.products.catalog(lotId, user),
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

  async create(
    cycleId: string,
    body: CreateMix,
    user: AuthUser,
  ): Promise<MixResponse> {
    const cycle = await this.prisma.cycle.findUnique({
      where: { id: cycleId },
      include: { lot: { select: { active: true, greenhouseId: true } } },
    });
    if (!cycle) throw new NotFoundException('El ciclo no existe');
    assertGreenhouse(user, cycle.lot.greenhouseId);
    if (!cycle.lot.active) {
      throw new ConflictException(
        'El lote está desactivado; pide al administrador que lo reactive',
      );
    }
    if (cycle.status !== 'ACTIVE') {
      throw new ConflictException(
        'El ciclo está cerrado; prepara en el ciclo activo del lote',
      );
    }
    if (!(await this.enabled())) throw new ConflictException(DISABLED);

    const date = body.date ?? todayInPeru();
    assertDateInCycle(date, fromDbDate(cycle.startDate));
    const { greenhouseId } = cycle.lot;
    const rows = await this.rows(body.products, date, greenhouseId);

    const row = await this.prisma.mix.create({
      data: {
        cycleId,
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
    return toMixResponse(row, user);
  }

  /** Only while it has no applications in force: they took liters of what it was. */
  async update(
    id: string,
    body: UpdateMix,
    user: AuthUser,
  ): Promise<MixResponse> {
    const mix = await this.changeable(id, user);
    const { greenhouseId } = mix.cycle.lot;

    const date = body.date ?? fromDbDate(mix.date);
    if (body.date !== undefined) {
      assertDateInCycle(
        date,
        fromDbDate(mix.cycle.startDate),
        mix.cycle.endDate,
      );
    }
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
          actionLogs: { none: { voidedAt: null } },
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
   * «Descartar resto»: what was left was thrown away and the mix leaves the
   * list. Its author or an admin, like editing; the kilos already left stock.
   */
  async discard(id: string, user: AuthUser): Promise<MixResponse> {
    const mix = await this.prisma.mix.findUnique({
      where: { id },
      select: {
        ...mixSelect,
        cycle: { select: { lot: { select: { greenhouseId: true } } } },
      },
    });
    if (!mix) throw new NotFoundException('El preparado no existe');
    assertGreenhouse(user, mix.cycle.lot.greenhouseId);
    if (!canChange(mix.user.id, user)) {
      throw new ForbiddenException(
        'Solo puedes descartar el resto de tus propios preparados',
      );
    }
    if (mix.voidedAt) throw new ConflictException('El preparado está anulado');
    if (mix.discardedAt)
      throw new ConflictException('El resto del preparado ya se descartó');
    if (toMixResponse(mix, user).remainingLiters <= 0) {
      throw new ConflictException(
        'El preparado ya se aplicó completo; no queda nada por descartar',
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
      throw notFoundAsConflict(error, 'El resto del preparado ya se descartó');
    }
  }

  /**
   * Voids a mix (like a log, PLAN §9): it stays, crossed out, and its kilos go
   * back to stock. Only while it has no applications in force.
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
            actionLogs: { none: { voidedAt: null } },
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

  /** Whether «Fertilización» is on in Plantilla; mixes are only for it. */
  private async enabled(): Promise<boolean> {
    const action = await this.prisma.action.findFirst({
      where: { detailType: DetailType.MIX_APPLICATION, active: true },
      select: { id: true },
    });
    return action !== null;
  }

  /** A mix its author (or an admin) may still edit or void. */
  private async changeable(id: string, user: AuthUser) {
    const mix = await this.prisma.mix.findUnique({
      where: { id },
      select: {
        userId: true,
        date: true,
        voidedAt: true,
        discardedAt: true,
        products: {
          orderBy: { order: 'asc' },
          select: { productId: true, kilos: true },
        },
        cycle: {
          select: {
            startDate: true,
            endDate: true,
            lot: { select: { greenhouseId: true } },
          },
        },
        _count: { select: { actionLogs: { where: { voidedAt: null } } } },
      },
    });
    if (!mix) throw new NotFoundException('El preparado no existe');
    assertGreenhouse(user, mix.cycle.lot.greenhouseId);
    if (!canChange(mix.userId, user)) {
      throw new ForbiddenException(
        'Solo puedes cambiar tus propios preparados',
      );
    }
    if (mix.voidedAt) throw new ConflictException('El preparado está anulado');
    if (mix.discardedAt) throw new ConflictException(DISCARDED);
    if (mix._count.actionLogs > 0)
      throw new ConflictException(HAS_APPLICATIONS);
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

/** MixProduct create data, with its MIX movement from the lot's greenhouse when it takes stock. */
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

function assertDateInCycle(
  date: string,
  start: string,
  end?: Date | null,
): void {
  if (date > todayInPeru()) {
    throw new BadRequestException('La fecha no puede ser posterior a hoy');
  }
  if (date < start) {
    throw new BadRequestException('La fecha es anterior al inicio del ciclo');
  }
  if (end && date > fromDbDate(end)) {
    throw new BadRequestException('La fecha es posterior al cierre del ciclo');
  }
}

/** A guarded update that found nothing: someone changed the mix in between. */
function notFoundAsConflict(error: unknown, message: string): unknown {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2025'
  ) {
    return new ConflictException(message);
  }
  return error;
}
