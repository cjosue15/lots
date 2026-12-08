import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { fromDbDate } from '../common/peru-date.js';
import { round } from '../products/units.js';
import { mixBalance, usesInForce } from './mix.response.js';

/** A cylinder filling as the check needs it. */
export interface CylinderState {
  id: string;
  greenhouseId: string;
  cylinder: number;
  date: Date;
  waterLiters: number;
  voidedAt: Date | null;
  discardedAt: Date | null;
  /** False once the cylinder was filled again after it. */
  current: boolean;
  /** Liters of its other applications in force. */
  used: number[];
}

/** What an application takes from one cylinder. */
export interface CylinderUse {
  mixId: string;
  liters: number;
  /**
   * When editing: the liters the application already took from this same
   * filling. Taking the same or fewer is always fine, even after the rest was
   * discarded or the cylinder was filled again.
   */
  previousLiters?: number;
}

/** Throws when the use does not fit the filling (PLAN §15, «Saldo»). */
export function checkCylinderUse(
  mix: CylinderState | undefined,
  use: CylinderUse,
  greenhouseId: string,
  date: string,
): asserts mix is CylinderState {
  if (!mix || mix.greenhouseId !== greenhouseId) {
    throw new BadRequestException('El cilindro no es de este invernadero');
  }
  const name = `cilindro ${mix.cylinder}`;
  if (mix.voidedAt) {
    throw new ConflictException(`El llenado del ${name} está anulado`);
  }
  const mixDate = fromDbDate(mix.date);
  if (date < mixDate) {
    throw new BadRequestException(
      `La aplicación no puede ser anterior al llenado del ${name} (${mixDate})`,
    );
  }
  if (use.previousLiters !== undefined && use.liters <= use.previousLiters) {
    return;
  }
  if (!mix.current) {
    throw new ConflictException(`El ${name} ya se volvió a llenar`);
  }
  if (mix.discardedAt) {
    throw new ConflictException(`Ya se descartó el resto del ${name}`);
  }
  const { remainingLiters } = mixBalance(mix.waterLiters, mix.used, false);
  if (use.liters > remainingLiters) {
    throw new BadRequestException(
      `Al ${name} le quedan ${round(remainingLiters, 2)} L; no se pueden usar ${use.liters} L`,
    );
  }
}

/**
 * Locks the fillings until the transaction ends and checks every use fits,
 * so two applications saved at once can't take the same liters. Returns the
 * cylinder number of each filling. `applicationId`: the one being edited or
 * restored, whose own liters don't count against the balance.
 */
export async function lockCylinderUses(
  tx: Prisma.TransactionClient,
  uses: CylinderUse[],
  greenhouseId: string,
  date: string,
  applicationId?: string,
): Promise<Map<string, number>> {
  const ids = [...new Set(uses.map((u) => u.mixId))].sort();
  // Always in the same order, so two applications never wait on each other.
  for (const id of ids) {
    await tx.$queryRaw`SELECT id FROM "Mix" WHERE id = ${id} FOR UPDATE`;
  }
  const mixes = await tx.mix.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      greenhouseId: true,
      cylinder: true,
      date: true,
      createdAt: true,
      waterLiters: true,
      voidedAt: true,
      discardedAt: true,
      uses: {
        where: {
          ...usesInForce,
          applicationId: applicationId ? { not: applicationId } : undefined,
        },
        select: { liters: true },
      },
    },
  });
  const newer = mixes.length
    ? await tx.mix.findMany({
        where: {
          greenhouseId,
          voidedAt: null,
          OR: mixes.map((m) => ({
            cylinder: m.cylinder,
            createdAt: { gt: m.createdAt },
          })),
        },
        select: { cylinder: true, createdAt: true },
      })
    : [];

  const byId = new Map(
    mixes.map((m) => [
      m.id,
      {
        ...m,
        current: !newer.some(
          (n) => n.cylinder === m.cylinder && n.createdAt > m.createdAt,
        ),
        used: m.uses.map((u) => u.liters),
      },
    ]),
  );
  const cylinders = new Map<string, number>();
  for (const use of uses) {
    const mix = byId.get(use.mixId);
    checkCylinderUse(mix, use, greenhouseId, date);
    cylinders.set(mix.id, mix.cylinder);
  }
  return cylinders;
}
