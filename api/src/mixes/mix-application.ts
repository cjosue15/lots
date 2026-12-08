import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { fromDbDate } from '../common/peru-date.js';
import { round } from '../products/units.js';
import { mixBalance } from './mix.response.js';

/** What a «Fertilización» log asks of its mix (PLAN §15). */
export interface MixApplication {
  mixId: string;
  /** The log's cycle: a mix belongs to one. */
  cycleId: string;
  /** The log's date, `YYYY-MM-DD`. */
  date: string;
  liters: number;
  /** When editing: the log itself, whose liters go back to the balance. */
  logId?: string;
  /**
   * When editing: the liters it already took from this same mix. Applying
   * the same or fewer is always fine, even after the rest was discarded.
   */
  previousLiters?: number;
}

/** The mix as the check needs it. */
export interface MixState {
  cycleId: string;
  date: Date;
  waterLiters: number;
  voidedAt: Date | null;
  discardedAt: Date | null;
  /** Liters of its other logs in force. */
  applied: (number | null)[];
}

/** Throws when the application does not fit the mix (PLAN §15, «Saldo»). */
export function checkMixApplication(
  mix: MixState | null,
  app: MixApplication,
): asserts mix is MixState {
  if (!mix || mix.cycleId !== app.cycleId) {
    throw new BadRequestException('El preparado no es de este ciclo');
  }
  if (mix.voidedAt) {
    throw new ConflictException('El preparado está anulado');
  }
  const mixDate = fromDbDate(mix.date);
  if (app.date < mixDate) {
    throw new BadRequestException(
      `La aplicación no puede ser anterior al preparado (${mixDate})`,
    );
  }
  if (app.previousLiters !== undefined && app.liters <= app.previousLiters) {
    return;
  }
  if (mix.discardedAt) {
    throw new ConflictException('El resto de este preparado ya se descartó');
  }
  const { remainingLiters } = mixBalance(mix.waterLiters, mix.applied, false);
  if (app.liters > remainingLiters) {
    throw new BadRequestException(
      `Del preparado quedan ${round(remainingLiters, 2)} L; no se pueden aplicar ${app.liters} L`,
    );
  }
}

/**
 * Locks the mix row until the transaction ends and checks the application
 * fits, so two logs saved at once can't take the same liters. Returns the
 * mix's date, which names it in the log's history.
 */
export async function lockMixApplication(
  tx: Prisma.TransactionClient,
  app: MixApplication,
): Promise<string> {
  await tx.$queryRaw`SELECT id FROM "Mix" WHERE id = ${app.mixId} FOR UPDATE`;
  const mix = await tx.mix.findUnique({
    where: { id: app.mixId },
    select: {
      cycleId: true,
      date: true,
      waterLiters: true,
      voidedAt: true,
      discardedAt: true,
      actionLogs: {
        where: {
          voidedAt: null,
          id: app.logId ? { not: app.logId } : undefined,
        },
        select: { mixLiters: true },
      },
    },
  });
  const state = mix && {
    ...mix,
    applied: mix.actionLogs.map((log) => log.mixLiters),
  };
  checkMixApplication(state, app);
  return fromDbDate(state.date);
}
