import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from './auth-user.js';
import { assertGreenhouse, canSeeGreenhouse, greenhouseFilter } from './greenhouse-scope.js';

const admin = { role: 'admin', greenhouseIds: null } as AuthUser;
const hector = { role: 'employee', greenhouseIds: ['carmen'] } as AuthUser;
const unassigned = {
  role: 'employee',
  greenhouseIds: [] as string[],
} as AuthUser;

describe('greenhouse scope', () => {
  it('lets admins see every greenhouse', () => {
    expect(greenhouseFilter(admin)).toBeUndefined();
    expect(canSeeGreenhouse(admin, 'any')).toBe(true);
  });

  it('limits an engineer to their greenhouses', () => {
    expect(greenhouseFilter(hector)).toEqual({ in: ['carmen'] });
    expect(() => assertGreenhouse(hector, 'carmen')).not.toThrow();
    expect(() => assertGreenhouse(hector, 'bungalows')).toThrow(ForbiddenException);
  });

  it('shows nothing to an engineer without greenhouses', () => {
    expect(greenhouseFilter(unassigned)).toEqual({ in: [] });
    expect(canSeeGreenhouse(unassigned, 'carmen')).toBe(false);
  });
});
