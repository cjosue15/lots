import type { DoseUnit, Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth-user.js';
import { canChange } from '../action-logs/action-log.response.js';
import { fromDbDate } from '../common/peru-date.js';
import { round } from '../products/units.js';

type Person = { id: string; displayName: string };

/** Uses of a mix that count: those of applications in force. */
export const usesInForce = {
  application: { voidedAt: null },
} satisfies Prisma.MixApplicationCylinderWhereInput;

/** Prisma `select` shared by every query that returns mixes. */
export const mixSelect = {
  id: true,
  greenhouseId: true,
  cylinder: true,
  date: true,
  waterLiters: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, displayName: true } },
  discardedAt: true,
  discardedBy: { select: { id: true, displayName: true } },
  voidedAt: true,
  voidReason: true,
  voidedBy: { select: { id: true, displayName: true } },
  products: {
    orderBy: { order: 'asc' },
    select: {
      productId: true,
      kilos: true,
      product: { select: { name: true, unit: true } },
    },
  },
  // The balance and the "no applications" rule use them.
  uses: { where: usesInForce, select: { liters: true } },
} satisfies Prisma.MixSelect;

export type MixRow = Prisma.MixGetPayload<{ select: typeof mixSelect }>;

/** One filling of a greenhouse cylinder (PLAN §15). */
export interface MixResponse {
  id: string;
  greenhouseId: string;
  cylinder: number;
  date: string;
  waterLiters: number;
  products: {
    productId: string;
    product: string;
    unit: DoseUnit;
    kilos: number;
  }[];
  notes: string | null;
  user: Person;
  /** Liters taken by its applications in force. */
  appliedLiters: number;
  /** What can still be used: 0 once used up, discarded or voided. */
  remainingLiters: number;
  /** Applications in force; while there are any it can't be edited or voided. */
  applications: number;
  /** «Descartar resto» (PLAN §15). */
  discarded: { at: Date; user: Person | null } | null;
  voided: { at: Date; reason: string; user: Person | null } | null;
  /** Its author or an admin, while it has no applications in force and is neither voided nor discarded. */
  canEdit: boolean;
  /**
   * Anyone who sees its greenhouse, while something is left: the cylinders are
   * shared, so whoever finds leftover mix can empty it to fill it again.
   */
  canDiscard: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Liters used and left (PLAN §15, «Saldo»): never stored, always worked out. */
export function mixBalance(
  waterLiters: number,
  used: number[],
  closed: boolean,
): { appliedLiters: number; remainingLiters: number } {
  const appliedLiters = round(used.reduce((sum, liters) => sum + liters, 0));
  const remainingLiters = closed
    ? 0
    : Math.max(0, round(waterLiters - appliedLiters));
  return { appliedLiters, remainingLiters };
}

export function toMixResponse(row: MixRow, viewer: AuthUser): MixResponse {
  const { appliedLiters, remainingLiters } = mixBalance(
    row.waterLiters,
    row.uses.map((use) => use.liters),
    !!row.discardedAt || !!row.voidedAt,
  );
  const applications = row.uses.length;
  return {
    id: row.id,
    greenhouseId: row.greenhouseId,
    cylinder: row.cylinder,
    date: fromDbDate(row.date),
    waterLiters: row.waterLiters,
    products: row.products.map((p) => ({
      productId: p.productId,
      product: p.product.name,
      unit: p.product.unit,
      kilos: p.kilos,
    })),
    notes: row.notes,
    user: row.user,
    appliedLiters,
    remainingLiters,
    applications,
    discarded: row.discardedAt
      ? { at: row.discardedAt, user: row.discardedBy }
      : null,
    voided: row.voidedAt
      ? { at: row.voidedAt, reason: row.voidReason ?? '', user: row.voidedBy }
      : null,
    canEdit:
      !row.voidedAt &&
      !row.discardedAt &&
      applications === 0 &&
      canChange(row.user.id, viewer),
    canDiscard: remainingLiters > 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
