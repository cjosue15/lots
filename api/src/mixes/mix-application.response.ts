import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth-user.js';
import { canChange } from '../action-logs/action-log.response.js';
import type { MixSnapshot } from '../action-logs/log-changes.js';
import { fromDbDate } from '../common/peru-date.js';
import { round } from '../products/units.js';

type Person = { id: string; displayName: string };

/** Prisma `select` shared by every query that returns applications. */
export const mixApplicationSelect = {
  id: true,
  greenhouseId: true,
  date: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, displayName: true } },
  voidedAt: true,
  voidReason: true,
  voidedBy: { select: { id: true, displayName: true } },
  cylinders: {
    orderBy: { mix: { cylinder: 'asc' } },
    select: { liters: true, mix: { select: { id: true, cylinder: true } } },
  },
  actionLogs: {
    orderBy: { cycle: { lot: { number: 'asc' } } },
    select: {
      id: true,
      cycle: { select: { lot: { select: { id: true, number: true } } } },
    },
  },
} satisfies Prisma.MixApplicationSelect;

export type MixApplicationRow = Prisma.MixApplicationGetPayload<{
  select: typeof mixApplicationSelect;
}>;

/** A «Fertilización» of a greenhouse (PLAN §15). */
export interface MixApplicationResponse {
  id: string;
  greenhouseId: string;
  date: string;
  /** All its cylinders together, for all its lots: not split among them. */
  liters: number;
  cylinders: { mixId: string; cylinder: number; liters: number }[];
  /** Its lots, each with the log it put in the lot's timeline. */
  lots: { id: string; number: number; logId: string }[];
  notes: string | null;
  user: Person;
  voided: { at: Date; reason: string; user: Person | null } | null;
  /** Its author or an admin, while it is in force. */
  canEdit: boolean;
  /** Same people, while it is voided. */
  canRestore: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toMixApplicationResponse(
  row: MixApplicationRow,
  viewer: AuthUser,
): MixApplicationResponse {
  const cylinders = row.cylinders.map((c) => ({
    mixId: c.mix.id,
    cylinder: c.mix.cylinder,
    liters: c.liters,
  }));
  const mine = canChange(row.user.id, viewer);
  return {
    id: row.id,
    greenhouseId: row.greenhouseId,
    date: fromDbDate(row.date),
    liters: round(cylinders.reduce((sum, c) => sum + c.liters, 0)),
    cylinders,
    lots: row.actionLogs.map((log) => ({
      id: log.cycle.lot.id,
      number: log.cycle.lot.number,
      logId: log.id,
    })),
    notes: row.notes,
    user: row.user,
    voided: row.voidedAt
      ? { at: row.voidedAt, reason: row.voidReason ?? '', user: row.voidedBy }
      : null,
    canEdit: !row.voidedAt && mine,
    canRestore: !!row.voidedAt && mine,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** How the history of each of its logs shows it. */
export function mixSnapshot(
  cylinders: { cylinder: number; liters: number }[],
  lots: number[],
): MixSnapshot {
  const sorted = [...cylinders].sort((a, b) => a.cylinder - b.cylinder);
  return {
    liters: round(sorted.reduce((sum, c) => sum + c.liters, 0)),
    cylinders: sorted.map(({ cylinder, liters }) => ({ cylinder, liters })),
    lots: [...lots].sort((a, b) => a - b),
  };
}
