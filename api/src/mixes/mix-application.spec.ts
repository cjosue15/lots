import { BadRequestException, ConflictException } from '@nestjs/common';
import { checkMixApplication, type MixState } from './mix-application.js';

const mix = (over: Partial<MixState> = {}): MixState => ({
  cycleId: 'c1',
  date: new Date('2026-12-03T00:00:00Z'),
  waterLiters: 1000,
  voidedAt: null,
  discardedAt: null,
  applied: [200],
  ...over,
});

const app = { mixId: 'm1', cycleId: 'c1', date: '2026-12-04', liters: 300 };

describe('checkMixApplication', () => {
  it('lets an application take up to what is left', () => {
    expect(() => checkMixApplication(mix(), app)).not.toThrow();
    expect(() =>
      checkMixApplication(mix(), { ...app, liters: 800 }),
    ).not.toThrow();
  });

  it('refuses more liters than are left', () => {
    expect(() => checkMixApplication(mix(), { ...app, liters: 800.5 })).toThrow(
      'Del preparado quedan 800 L; no se pueden aplicar 800.5 L',
    );
  });

  it('refuses a mix of another cycle, or one that does not exist', () => {
    expect(() => checkMixApplication(mix({ cycleId: 'c2' }), app)).toThrow(
      BadRequestException,
    );
    expect(() => checkMixApplication(null, app)).toThrow(BadRequestException);
  });

  it('refuses an application dated before the mix', () => {
    expect(() =>
      checkMixApplication(mix(), { ...app, date: '2026-12-02' }),
    ).toThrow('La aplicación no puede ser anterior al preparado (2026-12-03)');
  });

  it('refuses a voided mix and a discarded one', () => {
    expect(() =>
      checkMixApplication(mix({ voidedAt: new Date() }), app),
    ).toThrow(ConflictException);
    expect(() =>
      checkMixApplication(mix({ discardedAt: new Date() }), app),
    ).toThrow('El resto de este preparado ya se descartó');
  });

  it('lets an edit keep or lower its liters, even after the rest was discarded', () => {
    const used = mix({ discardedAt: new Date(), applied: [700] });
    expect(() =>
      checkMixApplication(used, { ...app, liters: 250, previousLiters: 300 }),
    ).not.toThrow();
    expect(() =>
      checkMixApplication(used, { ...app, liters: 350, previousLiters: 300 }),
    ).toThrow(ConflictException);
  });
});
