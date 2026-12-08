import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DetailType, Prisma } from '../generated/prisma/client.js';
import { canChange } from '../action-logs/action-log.response.js';
import type { VoidSnapshot } from '../action-logs/log-changes.js';
import type { AuthUser } from '../auth/auth-user.js';
import { assertGreenhouse } from '../auth/greenhouse-scope.js';
import { fromDbDate, todayInPeru, toDbDate } from '../common/peru-date.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type CylinderUse, lockCylinderUses } from './cylinder-use.js';
import {
  mixApplicationSelect,
  type MixApplicationResponse,
  mixSnapshot,
  toMixApplicationResponse,
} from './mix-application.response.js';
import type {
  CreateMixApplication,
  UpdateMixApplication,
} from './mixes.schemas.js';
import { DISABLED, notFoundAsConflict } from './mixes.service.js';

/** How many applications the cylinders screen shows. */
const LIST_LIMIT = 50;

const BAD_LOTS =
  'Algún lote no es de este invernadero, está desactivado o no tiene ciclo activo';

/** A lot the application waters, with the cycle its log goes in. */
interface TargetLot {
  id: string;
  number: number;
  cycleId: string;
  /** Its log, when the application already waters it. */
  logId?: string;
}

/**
 * «Fertilización» (PLAN §15): liters taken from some cylinders of a
 * greenhouse for the lots the engineer chose, not split among them. Each lot
 * gets a MIX_APPLICATION log in its timeline, edited and voided with it.
 */
@Injectable()
export class MixApplicationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first, voided included. */
  async list(
    greenhouseId: string,
    user: AuthUser,
  ): Promise<MixApplicationResponse[]> {
    assertGreenhouse(user, greenhouseId);
    const rows = await this.prisma.mixApplication.findMany({
      where: { greenhouseId },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: LIST_LIMIT,
      select: mixApplicationSelect,
    });
    return rows.map((row) => toMixApplicationResponse(row, user));
  }

  async findOne(id: string, user: AuthUser): Promise<MixApplicationResponse> {
    const row = await this.prisma.mixApplication.findUnique({
      where: { id },
      select: mixApplicationSelect,
    });
    if (!row) throw new NotFoundException('La aplicación no existe');
    assertGreenhouse(user, row.greenhouseId);
    return toMixApplicationResponse(row, user);
  }

  async create(
    greenhouseId: string,
    body: CreateMixApplication,
    user: AuthUser,
  ): Promise<MixApplicationResponse> {
    const greenhouse = await this.prisma.greenhouse.findUnique({
      where: { id: greenhouseId },
      select: { id: true },
    });
    if (!greenhouse) throw new NotFoundException('El invernadero no existe');
    assertGreenhouse(user, greenhouseId);
    const action = await this.prisma.action.findFirst({
      where: { detailType: DetailType.MIX_APPLICATION, active: true },
      select: { id: true, name: true, phaseId: true },
    });
    if (!action) throw new ConflictException(DISABLED);

    const date = body.date ?? todayInPeru();
    assertNotFuture(date);
    const lots = await this.targetLots(body.lotIds, greenhouseId, date, []);

    const row = await this.prisma.$transaction(async (tx) => {
      await lockCylinderUses(tx, body.cylinders, greenhouseId, date);
      return tx.mixApplication.create({
        data: {
          greenhouseId,
          date: toDbDate(date),
          notes: body.notes ?? null,
          userId: user.id,
          cylinders: {
            create: body.cylinders.map((c) => ({
              mixId: c.mixId,
              liters: c.liters,
            })),
          },
          actionLogs: {
            create: lots.map((lot) => ({
              cycleId: lot.cycleId,
              actionId: action.id,
              name: action.name,
              phaseId: action.phaseId,
              date: toDbDate(date),
              details: Prisma.DbNull,
              userId: user.id,
            })),
          },
        },
        select: mixApplicationSelect,
      });
    });
    return toMixApplicationResponse(row, user);
  }

  /**
   * Edits the whole application. Lots taken out lose its log; lots added get
   * one. The logs that stay record the change in their history.
   */
  async update(
    id: string,
    body: UpdateMixApplication,
    user: AuthUser,
  ): Promise<MixApplicationResponse> {
    const app = await this.changeable(id, user, 'editar');
    const { greenhouseId } = app;

    const beforeDate = fromDbDate(app.date);
    const date = body.date ?? beforeDate;
    if (body.date !== undefined) assertNotFuture(date);

    const kept = app.actionLogs.map((log) => ({
      id: log.cycle.lot.id,
      number: log.cycle.lot.number,
      cycleId: log.cycle.id,
      logId: log.id,
      cycle: log.cycle,
    }));
    const lots = await this.targetLots(
      body.lotIds ?? kept.map((lot) => lot.id),
      greenhouseId,
      date,
      kept,
    );

    const previous = new Map(app.cylinders.map((c) => [c.mixId, c.liters]));
    const uses: CylinderUse[] = (
      body.cylinders ??
      app.cylinders.map((c) => ({ mixId: c.mixId, liters: c.liters }))
    ).map((c) => ({ ...c, previousLiters: previous.get(c.mixId) }));

    const before = {
      date: beforeDate,
      mix: mixSnapshot(
        app.cylinders.map((c) => ({
          cylinder: c.mix.cylinder,
          liters: c.liters,
        })),
        kept.map((lot) => lot.number),
      ),
    };

    const keptIds = new Set(lots.flatMap((lot) => lot.logId ?? []));
    const removed = app.actionLogs
      .filter((log) => !keptIds.has(log.id))
      .map((log) => log.id);
    const added = lots.filter((lot) => !lot.logId);

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const cylinders = await lockCylinderUses(
          tx,
          uses,
          greenhouseId,
          date,
          id,
        );
        const after = {
          date,
          mix: mixSnapshot(
            uses.map((u) => ({
              cylinder: cylinders.get(u.mixId)!,
              liters: u.liters,
            })),
            lots.map((lot) => lot.number),
          ),
        };
        const changed =
          after.date !== before.date ||
          JSON.stringify(after.mix) !== JSON.stringify(before.mix);

        await tx.mixApplication.update({
          // Guards against a void that came in since it was read.
          where: { id, voidedAt: null },
          data: {
            date: toDbDate(date),
            notes: body.notes === undefined ? undefined : (body.notes ?? null),
            cylinders: body.cylinders
              ? {
                  deleteMany: {},
                  create: body.cylinders.map((c) => ({
                    mixId: c.mixId,
                    liters: c.liters,
                  })),
                }
              : undefined,
          },
        });
        if (removed.length) {
          await tx.actionLogChange.deleteMany({
            where: { actionLogId: { in: removed } },
          });
          await tx.actionLog.deleteMany({ where: { id: { in: removed } } });
        }
        if (added.length) {
          await tx.actionLog.createMany({
            data: added.map((lot) => ({
              cycleId: lot.cycleId,
              actionId: app.action.id,
              name: app.action.name,
              phaseId: app.action.phaseId,
              date: toDbDate(date),
              details: Prisma.DbNull,
              userId: app.userId,
              mixApplicationId: id,
            })),
          });
        }
        const stay = [...keptIds];
        if (stay.length && changed) {
          await tx.actionLog.updateMany({
            where: { id: { in: stay } },
            data: { date: toDbDate(date) },
          });
          await tx.actionLogChange.createMany({
            data: stay.map((logId) => ({
              actionLogId: logId,
              userId: user.id,
              before: diff(before, after, 'before'),
              after: diff(before, after, 'after'),
            })),
          });
        }
        return tx.mixApplication.findUniqueOrThrow({
          where: { id },
          select: mixApplicationSelect,
        });
      });
      return toMixApplicationResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, 'La aplicación está anulada');
    }
  }

  /** Voids it and its logs (PLAN §9): its liters go back to the cylinders. */
  async void(
    id: string,
    reason: string,
    user: AuthUser,
  ): Promise<MixApplicationResponse> {
    await this.changeable(id, user, 'anular');
    const at = new Date();
    try {
      const [row] = await this.prisma.$transaction([
        this.prisma.mixApplication.update({
          // A second, simultaneous void finds it already voided.
          where: { id, voidedAt: null },
          data: { voidedAt: at, voidedById: user.id, voidReason: reason },
          select: mixApplicationSelect,
        }),
        this.prisma.actionLog.updateMany({
          where: { mixApplicationId: id, voidedAt: null },
          data: { voidedAt: at, voidedById: user.id, voidReason: reason },
        }),
      ]);
      return toMixApplicationResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, 'La aplicación ya está anulada');
    }
  }

  /**
   * Restores a voided application and its logs. Its liters are taken from
   * the cylinders again, so they must still fit; each log keeps the void it
   * undid in its history.
   */
  async restore(id: string, user: AuthUser): Promise<MixApplicationResponse> {
    const app = await this.prisma.mixApplication.findUnique({
      where: { id },
      select: {
        greenhouseId: true,
        userId: true,
        date: true,
        voidedAt: true,
        voidReason: true,
        voidedBy: { select: { displayName: true } },
        cylinders: { select: { mixId: true, liters: true } },
        actionLogs: { select: { id: true } },
      },
    });
    if (!app) throw new NotFoundException('La aplicación no existe');
    assertGreenhouse(user, app.greenhouseId);
    if (!canChange(app.userId, user)) {
      throw new ForbiddenException(
        'Solo puedes restaurar tus propias aplicaciones',
      );
    }
    if (!app.voidedAt) {
      throw new ConflictException('La aplicación no está anulada');
    }
    const voided: VoidSnapshot = {
      at: app.voidedAt.toISOString(),
      reason: app.voidReason ?? '',
      user: app.voidedBy?.displayName ?? null,
    };

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await lockCylinderUses(
          tx,
          app.cylinders,
          app.greenhouseId,
          fromDbDate(app.date),
          id,
        );
        await tx.mixApplication.update({
          where: { id, voidedAt: { not: null } },
          data: { voidedAt: null, voidedById: null, voidReason: null },
        });
        await tx.actionLog.updateMany({
          where: { mixApplicationId: id },
          data: { voidedAt: null, voidedById: null, voidReason: null },
        });
        await tx.actionLogChange.createMany({
          data: app.actionLogs.map((log) => ({
            actionLogId: log.id,
            userId: user.id,
            before: { voided } as unknown as Prisma.InputJsonValue,
            after: { voided: null },
          })),
        });
        return tx.mixApplication.findUniqueOrThrow({
          where: { id },
          select: mixApplicationSelect,
        });
      });
      return toMixApplicationResponse(row, user);
    } catch (error) {
      throw notFoundAsConflict(error, 'La aplicación ya fue restaurada');
    }
  }

  /** An application its author (or an admin) may still edit or void. */
  private async changeable(id: string, user: AuthUser, verb: string) {
    const app = await this.prisma.mixApplication.findUnique({
      where: { id },
      select: {
        greenhouseId: true,
        userId: true,
        date: true,
        voidedAt: true,
        cylinders: {
          select: {
            mixId: true,
            liters: true,
            mix: { select: { cylinder: true } },
          },
        },
        actionLogs: {
          select: {
            id: true,
            cycle: {
              select: {
                id: true,
                startDate: true,
                endDate: true,
                lot: { select: { id: true, number: true } },
              },
            },
          },
        },
      },
    });
    if (!app) throw new NotFoundException('La aplicación no existe');
    assertGreenhouse(user, app.greenhouseId);
    if (!canChange(app.userId, user)) {
      throw new ForbiddenException(
        `Solo puedes ${verb} tus propias aplicaciones`,
      );
    }
    if (app.voidedAt) {
      throw new ConflictException('La aplicación está anulada');
    }
    const action = await this.prisma.action.findFirst({
      where: { detailType: DetailType.MIX_APPLICATION },
      select: { id: true, name: true, phaseId: true },
    });
    if (!action) throw new ConflictException(DISABLED);
    return { ...app, action };
  }

  /**
   * The lots to water, in the order sent. A lot it already waters keeps its
   * log and cycle; a new one needs an active cycle. The date must fall inside
   * each cycle.
   */
  private async targetLots(
    lotIds: string[],
    greenhouseId: string,
    date: string,
    kept: (TargetLot & { cycle: { startDate: Date; endDate: Date | null } })[],
  ): Promise<TargetLot[]> {
    const keptById = new Map(kept.map((lot) => [lot.id, lot]));
    const fresh = lotIds.filter((id) => !keptById.has(id));
    const rows = fresh.length
      ? await this.prisma.lot.findMany({
          where: { id: { in: fresh }, greenhouseId, active: true },
          select: {
            id: true,
            number: true,
            cycles: {
              where: { status: 'ACTIVE' },
              select: { id: true, startDate: true },
            },
          },
        })
      : [];
    const freshById = new Map(rows.map((row) => [row.id, row]));

    return lotIds.map((id) => {
      const old = keptById.get(id);
      if (old) {
        assertDateInCycle(
          date,
          old.number,
          fromDbDate(old.cycle.startDate),
          old.cycle.endDate && fromDbDate(old.cycle.endDate),
        );
        return {
          id,
          number: old.number,
          cycleId: old.cycleId,
          logId: old.logId,
        };
      }
      const lot = freshById.get(id);
      const cycle = lot?.cycles[0];
      if (!lot || !cycle) throw new BadRequestException(BAD_LOTS);
      assertDateInCycle(date, lot.number, fromDbDate(cycle.startDate), null);
      return { id, number: lot.number, cycleId: cycle.id };
    });
  }
}

/** The fields that changed, for one side of an ActionLogChange. */
function diff(
  before: { date: string; mix: object },
  after: { date: string; mix: object },
  side: 'before' | 'after',
): Prisma.InputJsonValue {
  const source = side === 'before' ? before : after;
  const out: Record<string, unknown> = {};
  if (before.date !== after.date) out.date = source.date;
  if (JSON.stringify(before.mix) !== JSON.stringify(after.mix)) {
    out.mix = source.mix;
  }
  return out as Prisma.InputJsonValue;
}

function assertNotFuture(date: string): void {
  if (date > todayInPeru()) {
    throw new BadRequestException('La fecha no puede ser posterior a hoy');
  }
}

function assertDateInCycle(
  date: string,
  lot: number,
  start: string,
  end: string | null,
): void {
  if (date < start) {
    throw new BadRequestException(
      `La fecha es anterior al inicio del ciclo del lote ${lot} (${start})`,
    );
  }
  if (end && date > end) {
    throw new BadRequestException(
      `La fecha es posterior al cierre del ciclo del lote ${lot} (${end})`,
    );
  }
}
