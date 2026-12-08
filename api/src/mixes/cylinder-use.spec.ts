import { BadRequestException, ConflictException } from '@nestjs/common';
import { checkCylinderUse, type CylinderState } from './cylinder-use.js';

const mix = (over: Partial<CylinderState> = {}): CylinderState => ({
  id: 'm1',
  greenhouseId: 'g1',
  cylinder: 3,
  date: new Date('2026-12-03T00:00:00Z'),
  waterLiters: 1000,
  voidedAt: null,
  discardedAt: null,
  current: true,
  used: [200],
  ...over,
});

const use = { mixId: 'm1', liters: 300 };
const check = (
  state: CylinderState | undefined,
  over = {},
  date = '2026-12-04',
) => checkCylinderUse(state, { ...use, ...over }, 'g1', date);

describe('checkCylinderUse', () => {
  it('lets an application take up to what is left', () => {
    expect(() => check(mix())).not.toThrow();
    expect(() => check(mix(), { liters: 800 })).not.toThrow();
  });

  it('refuses more liters than are left', () => {
    expect(() => check(mix(), { liters: 800.5 })).toThrow(
      'Al cilindro 3 le quedan 800 L; no se pueden usar 800.5 L',
    );
  });

  it('refuses a filling of another greenhouse, or one that does not exist', () => {
    expect(() => check(undefined)).toThrow(BadRequestException);
    expect(() => check(mix({ greenhouseId: 'g2' }))).toThrow(
      'El cilindro no es de este invernadero',
    );
  });

  it('refuses a date before the filling', () => {
    expect(() => check(mix(), {}, '2026-12-02')).toThrow(
      'La aplicación no puede ser anterior al llenado del cilindro 3 (2026-12-03)',
    );
  });

  it('refuses a voided, discarded or refilled cylinder', () => {
    expect(() => check(mix({ voidedAt: new Date() }))).toThrow(
      ConflictException,
    );
    expect(() => check(mix({ discardedAt: new Date() }))).toThrow(
      'Ya se descartó el resto del cilindro 3',
    );
    expect(() => check(mix({ current: false }))).toThrow(
      'El cilindro 3 ya se volvió a llenar',
    );
  });

  it('lets an edit keep or lower its liters, even after a discard or a refill', () => {
    const closed = mix({
      discardedAt: new Date(),
      current: false,
      used: [1000],
    });
    expect(() =>
      check(closed, { liters: 300, previousLiters: 300 }),
    ).not.toThrow();
    expect(() => check(closed, { liters: 301, previousLiters: 300 })).toThrow(
      ConflictException,
    );
  });
});
