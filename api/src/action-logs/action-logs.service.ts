import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApplicationMethod,
  DetailType,
  type DoseUnit,
  Prisma,
  StockMovementType,
} from '../generated/prisma/client.js';
import { round } from '../products/units.js';
import type { AuthUser } from '../auth/auth-user.js';
import { assertGreenhouse } from '../auth/greenhouse-scope.js';
import { fromDbDate, todayInPeru, toDbDate } from '../common/peru-date.js';
import { lockMixApplication, type MixApplication } from '../mixes/mix-application.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type AppliedProductRow, ProductsService } from '../products/products.service.js';
import {
  actionLogDetailSelect,
  type ActionLogDetailResponse,
  actionLogSelect,
  type ActionLogResponse,
  canChange,
  toActionLogResponse,
} from './action-log.response.js';
import {
  diffSnapshots,
  type LogSnapshot,
  type ProductSnapshot,
  type VoidSnapshot,
} from './log-changes.js';
import {
  type CreateActionLog,
  detailSchemas,
  type ProductInput,
  type UpdateActionLog,
} from './action-logs.schemas.js';

const NO_PRODUCTS = 'Esta acción no lleva productos';
const NO_MIX = 'Esta acción no lleva preparado';

/** What restoring a voided log would leave below zero (PLAN §9). */
export interface RestorePreview {
  /** The lot's greenhouse, where the stock is taken from. */
  greenhouse: string;
  shortages: {
    productId: string;
    product: string;
    unit: DoseUnit;
    /** Now, in the product's unit. */
    stock: number;
    /** After restoring; always below zero. */
    after: number;
  }[];
}

@Injectable()
export class ActionLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async create(cycleId: string, body: CreateActionLog, user: AuthUser): Promise<ActionLogResponse> {
    const cycle = await this.prisma.cycle.findUnique({
      where: { id: cycleId },
      include: { lot: { select: { active: true, greenhouseId: true } } },
    });
    if (!cycle) {
      throw new NotFoundException('El ciclo no existe');
    }
    assertGreenhouse(user, cycle.lot.greenhouseId);
    if (!cycle.lot.active) {
      throw new ConflictException('El lote está desactivado; pide al administrador que lo reactive');
    }
    if (cycle.status !== 'ACTIVE') {
      throw new ConflictException('El ciclo está cerrado; registra en el ciclo activo del lote');
    }

    const date = body.date ?? todayInPeru();
    this.assertDateInCycle(date, fromDbDate(cycle.startDate));

    let name: string;
    let phaseId: string | null;
    let actionId: string | null = null;
    let details: Prisma.JsonObject | null = null;
    let products: AppliedProductRow[] = [];
    let mix: { mixId: string; liters: number } | null = null;

    if (body.actionId) {
      const action = await this.prisma.action.findUnique({ where: { id: body.actionId } });
      if (!action?.active) {
        throw new BadRequestException('La acción no existe o ya no está disponible');
      }
      actionId = action.id;
      name = action.name;
      phaseId = action.phaseId;
      details = this.parseDetails(action.detailType, body.details);
      products = await this.products.applicationRows(
        this.checkProducts(action.detailType, body.products),
        date,
        cycle.lot.greenhouseId,
      );
      mix = checkMix(action.detailType, body.mixId, body.mixLiters);
    } else {
      // "Otra acción": free name, optional phase, no extra fields.
      if (body.products?.length) {
        throw new BadRequestException(NO_PRODUCTS);
      }
      if (body.mixId !== undefined || body.mixLiters !== undefined) {
        throw new BadRequestException(NO_MIX);
      }
      name = body.name!;
      phaseId = body.phaseId ? await this.assertPhase(body.phaseId) : null;
    }

    const data = {
      cycleId,
      actionId,
      name,
      phaseId,
      date: toDbDate(date),
      details: details ?? Prisma.DbNull,
      notes: body.notes ?? null,
      progress: body.progress ?? null,
      userId: user.id,
      mixId: mix?.mixId ?? null,
      mixLiters: mix?.liters ?? null,
      products: {
        create: products.map((row, order) =>
          productCreate(row, order, date, user.id, cycle.lot.greenhouseId),
        ),
      },
    } satisfies Prisma.ActionLogUncheckedCreateInput;

    const row = mix
      ? // The mix stays locked until the log is saved: two at once can't take the same liters.
        await this.prisma.$transaction(async (tx) => {
          await lockMixApplication(tx, { ...mix, cycleId, date });
          return tx.actionLog.create({ data, select: actionLogSelect });
        })
      : await this.prisma.actionLog.create({ data, select: actionLogSelect });
    return toActionLogResponse(row, user);
  }

  /** Edits are audited: one ActionLogChange per edit, in the same transaction. */
  async update(id: string, body: UpdateActionLog, user: AuthUser): Promise<ActionLogResponse> {
    const log = await this.prisma.actionLog.findUnique({
      where: { id },
      include: {
        action: true,
        mix: { select: { date: true } },
        cycle: { include: { lot: { select: { greenhouseId: true } } } },
        products: {
          orderBy: { order: 'asc' },
          select: { productId: true, product: true, dose: true, doseUnit: true, method: true },
        },
      },
    });
    if (!log) {
      throw new NotFoundException('El registro no existe');
    }
    assertGreenhouse(user, log.cycle.lot.greenhouseId);
    if (!canChange(log.userId, user)) {
      throw new ForbiddenException('Solo puedes editar tus propios registros');
    }
    if (log.voidedAt) {
      throw new ConflictException('El registro está anulado; ya no se puede editar');
    }

    const before: LogSnapshot = {
      name: log.name,
      phaseId: log.phaseId,
      date: fromDbDate(log.date),
      details: log.details,
      products: log.products.map(toSnapshot),
      progress: log.progress,
      notes: log.notes,
      ...(log.mix && {
        mix: { date: fromDbDate(log.mix.date), liters: log.mixLiters ?? 0 },
      }),
    };
    const after = { ...before };
    // Applications take stock from their lot's greenhouse, which never changes.
    const { greenhouseId } = log.cycle.lot;
    if (body.date !== undefined) {
      this.assertDateInCycle(body.date, fromDbDate(log.cycle.startDate), log.cycle.endDate);
      after.date = body.date;
    }
    // Rows to write when products or the date change (the date moves their stock movements).
    let rows: (AppliedProductRow | ProductSnapshot)[] | null = null;
    // Checked again, with the mix locked, when its mix, liters or date change.
    let mixApp: MixApplication | null = null;

    if (log.action) {
      if (body.name !== undefined || body.phaseId !== undefined) {
        throw new BadRequestException(
          'El nombre y la fase solo se cambian en "Otra acción"',
        );
      }
      if (body.details !== undefined) {
        after.details = this.parseDetails(log.action.detailType, body.details);
      }
      if (body.products !== undefined) {
        rows = await this.products.applicationRows(
          this.checkProducts(log.action.detailType, body.products),
          after.date,
          greenhouseId,
          new Set(log.products.flatMap((p) => (p.productId ? [p.productId] : []))),
        );
        after.products = rows.map(toSnapshot);
      }
      if (log.action.detailType === DetailType.MIX_APPLICATION) {
        const mixId = body.mixId ?? log.mixId!;
        const liters = body.mixLiters ?? log.mixLiters ?? 0;
        if (mixId !== log.mixId || liters !== log.mixLiters || after.date !== before.date) {
          mixApp = {
            mixId,
            cycleId: log.cycleId,
            date: after.date,
            liters,
            logId: id,
            previousLiters: mixId === log.mixId ? (log.mixLiters ?? 0) : undefined,
          };
          after.mix = { date: await this.mixDate(mixId), liters };
        }
      } else if (body.mixId !== undefined || body.mixLiters !== undefined) {
        throw new BadRequestException(NO_MIX);
      }
    } else {
      if (body.products?.length) {
        throw new BadRequestException(NO_PRODUCTS);
      }
      if (body.mixId !== undefined || body.mixLiters !== undefined) {
        throw new BadRequestException(NO_MIX);
      }
      if (body.name !== undefined) after.name = body.name;
      if (body.phaseId !== undefined) {
        after.phaseId = body.phaseId === null ? null : await this.assertPhase(body.phaseId);
      }
    }
    if (body.notes !== undefined) after.notes = body.notes ?? null;
    if (body.progress !== undefined) after.progress = body.progress;
    if (!rows && after.date !== before.date && log.products.length) {
      rows = await this.reapply(log.products, after.date, greenhouseId);
    }

    if (JSON.stringify(before) === JSON.stringify(after)) {
      const row = await this.prisma.actionLog.findUniqueOrThrow({
        where: { id },
        select: actionLogSelect,
      });
      return toActionLogResponse(row, user);
    }

    const change = {
      data: {
        actionLogId: id,
        userId: user.id,
        before: before as unknown as Prisma.InputJsonValue,
        after: after as unknown as Prisma.InputJsonValue,
      },
    } satisfies Prisma.ActionLogChangeCreateArgs;
    const update = {
      where: { id },
      data: {
        name: after.name,
        phaseId: after.phaseId,
        date: toDbDate(after.date),
        details: (after.details as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
        notes: after.notes,
        progress: after.progress,
        mixId: mixApp?.mixId,
        mixLiters: mixApp?.liters,
        products: rows
          ? {
              deleteMany: {},
              create: rows.map((row, order) =>
                productCreate(row, order, after.date, user.id, greenhouseId),
              ),
            }
          : undefined,
      },
      select: actionLogSelect,
    } satisfies Prisma.ActionLogUpdateArgs;

    // The change row goes first so the returned log already counts as edited.
    const row = mixApp
      ? await this.prisma.$transaction(async (tx) => {
          await lockMixApplication(tx, mixApp);
          await tx.actionLogChange.create(change);
          return tx.actionLog.update(update);
        })
      : (
          await this.prisma.$transaction([
            this.prisma.actionLogChange.create(change),
            this.prisma.actionLog.update(update),
          ])
        )[1];
    return toActionLogResponse(row, user);
  }

  /**
   * Voids a log (PLAN §9): it stays, crossed out, with who voided it and why.
   * Its stock movements are removed in the same transaction, so the products
   * go back to stock; the applied products stay for the history.
   */
  async void(id: string, reason: string, user: AuthUser): Promise<ActionLogResponse> {
    const log = await this.prisma.actionLog.findUnique({
      where: { id },
      select: {
        userId: true,
        voidedAt: true,
        cycle: { select: { lot: { select: { greenhouseId: true } } } },
      },
    });
    if (!log) {
      throw new NotFoundException('El registro no existe');
    }
    assertGreenhouse(user, log.cycle.lot.greenhouseId);
    if (!canChange(log.userId, user)) {
      throw new ForbiddenException('Solo puedes anular tus propios registros');
    }
    if (log.voidedAt) {
      throw new ConflictException('El registro ya está anulado');
    }

    try {
      const [, row] = await this.prisma.$transaction([
        this.prisma.stockMovement.deleteMany({ where: { actionLogProduct: { actionLogId: id } } }),
        this.prisma.actionLog.update({
          // `voidedAt: null` keeps a second, simultaneous void from overwriting the first.
          where: { id, voidedAt: null },
          data: { voidedAt: new Date(), voidedById: user.id, voidReason: reason },
          select: actionLogSelect,
        }),
      ]);
      return toActionLogResponse(row, user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('El registro ya está anulado');
      }
      throw error;
    }
  }

  /**
   * Products that would end below zero in the lot's greenhouse if the log
   * were restored, to warn before restoring. Restoring is never blocked by
   * it: negative stock is allowed (PLAN §14, "Puesta en marcha").
   */
  async restorePreview(id: string, user: AuthUser): Promise<RestorePreview> {
    const { log, rows } = await this.restorable(id, user);
    const { greenhouse } = log.cycle.lot;
    // A product may appear in several rows: add up what it takes.
    const taken = new Map<string, { product: string; quantity: number }>();
    for (const row of rows) {
      if (!row.movement) continue;
      const entry = taken.get(row.productId) ?? { product: row.product, quantity: 0 };
      entry.quantity -= row.movement.quantity;
      taken.set(row.productId, entry);
    }
    if (!taken.size) return { greenhouse: greenhouse.name, shortages: [] };

    const current = await this.products.stockAndUnits([...taken.keys()], greenhouse.id);
    const shortages = [...taken].flatMap(([productId, { product, quantity }]) => {
      const now = current.get(productId);
      if (!now) return [];
      const after = round(now.stock - quantity);
      return after < 0 ? [{ productId, product, unit: now.unit, stock: now.stock, after }] : [];
    });
    return { greenhouse: greenhouse.name, shortages };
  }

  /**
   * Restores a voided log (PLAN §9): it counts again for the phase, stock and
   * costs. Its catalog products take stock again, as on the log's date; the
   * void it undid is kept as an ActionLogChange, so the history still shows it.
   */
  async restore(id: string, user: AuthUser): Promise<ActionLogResponse> {
    const { log, rows, catalog } = await this.restorable(id, user);
    const greenhouseId = log.cycle.lot.greenhouse.id;
    const voided: VoidSnapshot = {
      at: log.voidedAt.toISOString(),
      reason: log.voidReason ?? '',
      user: log.voidedBy?.displayName ?? null,
    };

    const change = {
      data: {
        actionLogId: id,
        userId: user.id,
        before: { voided } as unknown as Prisma.InputJsonValue,
        after: { voided: null },
      },
    } satisfies Prisma.ActionLogChangeCreateArgs;
    const update = {
      // A second, simultaneous restore finds it no longer voided.
      where: { id, voidedAt: { not: null } },
      data: { voidedAt: null, voidedById: null, voidReason: null },
      select: actionLogSelect,
    } satisfies Prisma.ActionLogUpdateArgs;

    try {
      if (log.mixId) {
        const { mixId } = log;
        // Its liters are taken from the mix again: they must still fit (PLAN §15).
        const row = await this.prisma.$transaction(async (tx) => {
          await lockMixApplication(tx, {
            mixId,
            cycleId: log.cycleId,
            date: fromDbDate(log.date),
            liters: log.mixLiters ?? 0,
            logId: id,
          });
          await tx.actionLogChange.create(change);
          return tx.actionLog.update(update);
        });
        return toActionLogResponse(row, user);
      }
      // The change row goes first so the returned log already counts as edited.
      const [, row] = await this.prisma.$transaction([
        this.prisma.actionLogChange.create(change),
        this.prisma.actionLog.update(update),
        this.prisma.stockMovement.createMany({
          data: rows.flatMap((row, i) =>
            row.movement
              ? [
                  {
                    type: StockMovementType.APPLICATION,
                    date: log.date,
                    quantity: row.movement.quantity,
                    productId: row.productId,
                    greenhouseId,
                    actionLogProductId: catalog[i].id,
                    userId: user.id,
                  },
                ]
              : [],
          ),
        }),
      ]);
      return toActionLogResponse(row, user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2025' || error.code === 'P2002')
      ) {
        throw new ConflictException('El registro ya fue restaurado');
      }
      throw error;
    }
  }

  /**
   * A voided log the user may restore, with the stock rows its catalog
   * products would take again (on the log's date, in its lot's greenhouse).
   */
  private async restorable(id: string, user: AuthUser) {
    const log = await this.prisma.actionLog.findUnique({
      where: { id },
      select: {
        userId: true,
        cycleId: true,
        date: true,
        mixId: true,
        mixLiters: true,
        voidedAt: true,
        voidReason: true,
        voidedBy: { select: { displayName: true } },
        cycle: {
          select: { lot: { select: { greenhouse: { select: { id: true, name: true } } } } },
        },
        products: {
          orderBy: { order: 'asc' },
          select: { id: true, productId: true, dose: true, doseUnit: true, method: true },
        },
      },
    });
    if (!log) {
      throw new NotFoundException('El registro no existe');
    }
    assertGreenhouse(user, log.cycle.lot.greenhouse.id);
    if (!canChange(log.userId, user)) {
      throw new ForbiddenException('Solo puedes restaurar tus propios registros');
    }
    if (!log.voidedAt) {
      throw new ConflictException('El registro no está anulado');
    }

    // Products from before the catalog never took stock.
    const catalog = log.products.filter((p) => p.productId);
    const rows = await this.products.applicationRows(
      catalog.map((p) => ({
        productId: p.productId!,
        dose: p.dose,
        doseUnit: p.doseUnit,
        method: p.method,
      })),
      fromDbDate(log.date),
      log.cycle.lot.greenhouse.id,
      // A product deactivated since then can still go back.
      new Set(catalog.map((p) => p.productId!)),
    );
    // Narrowed: a restorable log is always voided.
    return { log: { ...log, voidedAt: log.voidedAt }, rows, catalog };
  }

  async findOne(id: string, user: AuthUser): Promise<ActionLogDetailResponse> {
    const row = await this.prisma.actionLog.findUnique({
      where: { id },
      select: actionLogDetailSelect,
    });
    if (!row) {
      throw new NotFoundException('El registro no existe');
    }
    assertGreenhouse(user, row.cycle.lot.greenhouse.id);

    // Only 9 phases: one small query turns stored phase ids into labels.
    const phases = row.changes.length
      ? await this.prisma.phase.findMany({ select: { id: true, order: true, name: true } })
      : [];
    const labels = new Map(phases.map((phase) => [phase.id, `${phase.order}. ${phase.name}`]));
    const phaseLabel = (phaseId: string) => labels.get(phaseId) ?? 'Fase eliminada';

    const { cycle } = row;
    return {
      ...toActionLogResponse(row, user, await this.continuesFrom(row)),
      lot: cycle.lot,
      cycle: {
        id: cycle.id,
        number: cycle.number,
        status: cycle.status,
        startDate: fromDbDate(cycle.startDate),
        endDate: cycle.endDate ? fromDbDate(cycle.endDate) : null,
      },
      changes: row.changes.map((change) => ({
        id: change.id,
        changedAt: change.changedAt,
        user: change.user,
        fields: diffSnapshots(
          change.before as Partial<LogSnapshot>,
          change.after as Partial<LogSnapshot>,
          phaseLabel,
        ),
      })),
    };
  }

  /**
   * Progress of the earlier log of the same action in the cycle, when it was
   * left unfinished ("venía de 75 %", PLAN §8). Same rule as the lot's
   * timeline: voided logs don't count as the earlier one.
   */
  private async continuesFrom(log: {
    id: string;
    cycleId: string;
    actionId: string | null;
    name: string;
    phase: { id: string } | null;
    date: Date;
    createdAt: Date;
  }): Promise<number | null> {
    const earlier = await this.prisma.actionLog.findFirst({
      where: {
        cycleId: log.cycleId,
        voidedAt: null,
        id: { not: log.id },
        ...(log.actionId
          ? { actionId: log.actionId }
          : { actionId: null, name: log.name, phaseId: log.phase?.id ?? null }),
        OR: [{ date: { lt: log.date } }, { date: log.date, createdAt: { lt: log.createdAt } }],
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      select: { progress: true },
    });
    return earlier?.progress ?? null;
  }

  /**
   * Validates extra fields; stores `null` when nothing was filled. Missing
   * details are checked as `{}`, so a required one (SPRAY's sprayer) still fails.
   */
  private parseDetails(
    type: DetailType,
    input: Record<string, unknown> | null | undefined,
  ): Prisma.JsonObject | null {
    const result = detailSchemas[type].safeParse(input ?? {});
    if (!result.success) {
      throw new BadRequestException(result.error.issues.map((issue) => issue.message));
    }
    const filled = Object.fromEntries(
      Object.entries(result.data).filter(([, value]) => value !== undefined),
    ) as Prisma.JsonObject;
    return Object.keys(filled).length ? filled : null;
  }

  /**
   * The log's products again for a new date: catalog products recompute their
   * movement; products from before the catalog are kept as they are.
   */
  private async reapply(
    existing: (ProductSnapshot & { productId: string | null })[],
    date: string,
    greenhouseId: string,
  ): Promise<(AppliedProductRow | ProductSnapshot)[]> {
    const catalog = existing.filter((p) => p.productId);
    const resolved = await this.products.applicationRows(
      catalog.map((p) => ({ ...p, productId: p.productId! })),
      date,
      greenhouseId,
      new Set(catalog.map((p) => p.productId!)),
    );
    return existing.map((p) => (p.productId ? resolved.shift()! : toSnapshot(p)));
  }

  /**
   * Products are only for APPLICATION, IRRIGATION_MIX and SPRAY actions. The
   * ones mixed into an irrigation (enmiendas) always go in through the
   * system; a fumigación is always sprayed.
   */
  private checkProducts(type: DetailType, products: ProductInput[] | undefined): ProductInput[] {
    if (!products?.length) {
      return [];
    }
    if (type === DetailType.IRRIGATION_MIX) {
      return products.map((p) => ({ ...p, method: ApplicationMethod.SYSTEM }));
    }
    if (type === DetailType.SPRAY) {
      return products.map((p) => ({ ...p, method: ApplicationMethod.SPRAY }));
    }
    if (type !== DetailType.APPLICATION) {
      throw new BadRequestException(NO_PRODUCTS);
    }
    return products;
  }

  /** The date that names a mix in the log's history; the lock checks the rest. */
  private async mixDate(mixId: string): Promise<string> {
    const mix = await this.prisma.mix.findUnique({ where: { id: mixId }, select: { date: true } });
    if (!mix) throw new BadRequestException('El preparado no es de este ciclo');
    return fromDbDate(mix.date);
  }

  private async assertPhase(phaseId: string): Promise<string> {
    const phase = await this.prisma.phase.findUnique({ where: { id: phaseId } });
    if (!phase) {
      throw new BadRequestException('La fase no existe');
    }
    return phase.id;
  }

  private assertDateInCycle(date: string, start: string, end?: Date | null): void {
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
}

/**
 * A MIX_APPLICATION log («Fertilización», PLAN §15) takes liters of one of the
 * cycle's mixes, and only it does.
 */
function checkMix(
  type: DetailType,
  mixId: string | undefined,
  liters: number | undefined,
): { mixId: string; liters: number } | null {
  if (type !== DetailType.MIX_APPLICATION) {
    if (mixId !== undefined || liters !== undefined) throw new BadRequestException(NO_MIX);
    return null;
  }
  if (!mixId) throw new BadRequestException('Elige el preparado');
  if (liters === undefined) throw new BadRequestException('Escribe los litros aplicados');
  return { mixId, liters };
}

const toSnapshot = ({ product, dose, doseUnit, method }: ProductSnapshot): ProductSnapshot => ({
  product,
  dose,
  doseUnit,
  method,
});

/** ActionLogProduct create data, with its stock movement (from the lot's greenhouse) when it takes stock. */
function productCreate(
  row: AppliedProductRow | ProductSnapshot,
  order: number,
  date: string,
  userId: string,
  greenhouseId: string,
): Prisma.ActionLogProductCreateWithoutActionLogInput {
  const snapshot = { ...toSnapshot(row), order };
  if (!('productId' in row)) return snapshot;
  return {
    ...snapshot,
    catalog: { connect: { id: row.productId } },
    movement: row.movement
      ? {
          create: {
            type: StockMovementType.APPLICATION,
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
