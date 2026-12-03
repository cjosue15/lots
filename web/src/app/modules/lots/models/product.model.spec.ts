import { compositionLabel, formatConcentration } from './product.model';

describe('formatConcentration', () => {
  it('keeps a plain percent as written', () => {
    expect(formatConcentration(11.5, 'PERCENT')).toBe('11.5 %');
  });

  it('adds the exact equivalent of the same basis', () => {
    expect(formatConcentration(500, 'G_L')).toBe('500 g/L (50 % p/v)');
    expect(formatConcentration(20, 'PERCENT_WW')).toBe('20 % p/p (200 g/kg)');
    expect(formatConcentration(10, 'ML_L')).toBe('10 ml/L (1 % v/v)');
  });
});

describe('compositionLabel', () => {
  it('joins each ingredient with its concentration, if any', () => {
    expect(
      compositionLabel([
        { name: 'Fluopyram', concentration: 500, concentrationUnit: 'G_L' },
        { name: 'Zinc', concentration: null, concentrationUnit: null },
      ]),
    ).toBe('Fluopyram 500 g/L (50 % p/v) · Zinc');
  });
});
