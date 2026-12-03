import { describe, expect, it } from 'vitest';
import { parseConcentration } from './concentration.js';

describe('parseConcentration', () => {
  it('reads a bare number or "%" as a plain percent', () => {
    expect(parseConcentration('50')).toEqual({ ok: true, value: 50, unit: 'PERCENT' });
    expect(parseConcentration(' 11,5 % ')).toEqual({ ok: true, value: 11.5, unit: 'PERCENT' });
  });

  it('reads each unit, in any case and spacing', () => {
    expect(parseConcentration('500 G/L')).toMatchObject({ unit: 'G_L', value: 500 });
    expect(parseConcentration('500gr/l')).toMatchObject({ unit: 'G_L' });
    expect(parseConcentration('20 g/Kg')).toMatchObject({ unit: 'G_KG' });
    expect(parseConcentration('50% P/P')).toMatchObject({ unit: 'PERCENT_WW' });
    expect(parseConcentration('50 % p / v')).toMatchObject({ unit: 'PERCENT_WV' });
    expect(parseConcentration('5% v/v')).toMatchObject({ unit: 'PERCENT_VV' });
    expect(parseConcentration('10 ml/L')).toMatchObject({ unit: 'ML_L' });
  });

  it('checks the ceiling of each unit', () => {
    expect(parseConcentration('1200 g/L')).toMatchObject({ ok: true });
    expect(parseConcentration('1200 g/kg')).toMatchObject({ ok: false });
    expect(parseConcentration('0%')).toMatchObject({ ok: false });
  });
});
