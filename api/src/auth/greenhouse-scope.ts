import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from './auth-user.js';

const NO_ACCESS = 'No tienes acceso a ese invernadero';

/** Prisma filter for the user's greenhouses: `undefined` = all (admins). */
export function greenhouseFilter(user: AuthUser): { in: string[] } | undefined {
  return user.greenhouseIds ? { in: user.greenhouseIds } : undefined;
}

export function canSeeGreenhouse(user: AuthUser, greenhouseId: string): boolean {
  return !user.greenhouseIds || user.greenhouseIds.includes(greenhouseId);
}

/** Engineers only work in their assigned greenhouses (PLAN §4). */
export function assertGreenhouse(user: AuthUser, greenhouseId: string): void {
  if (!canSeeGreenhouse(user, greenhouseId)) {
    throw new ForbiddenException(NO_ACCESS);
  }
}
