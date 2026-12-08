import {
  closedReason,
  describeCylinders,
  isOpen,
  joinNumbers,
  litersFromLevel,
  type Mix,
  mixSummary,
} from './mix.model';

const mix = (over: Partial<Mix> = {}): Mix => ({
  id: 'm1',
  greenhouseId: 'g1',
  cylinder: 3,
  date: '2026-12-03',
  waterLiters: 1000,
  products: [
    { productId: 'p1', product: 'Nitrato', unit: 'KG', kilos: 20 },
    { productId: 'p2', product: 'Sulfato', unit: 'KG', kilos: 20 },
  ],
  notes: null,
  user: { id: 'u1', displayName: 'Ana' },
  appliedLiters: 200,
  remainingLiters: 800,
  applications: 1,
  discarded: null,
  voided: null,
  canEdit: false,
  canDiscard: true,
  createdAt: '',
  updatedAt: '',
  ...over,
});

describe('mix model', () => {
  it('sums up its products', () => {
    expect(mixSummary(mix())).toBe('20 kg × 2 productos');
    expect(mixSummary(mix({ products: [mix().products[0]] }))).toBe('Nitrato 20 kg');
    expect(
      mixSummary(mix({ products: [mix().products[0], { ...mix().products[1], kilos: 5 }] })),
    ).toBe('2 productos');
  });

  it('is open while liters are left, and says why it closed', () => {
    expect(isOpen(mix())).toBe(true);
    expect(isOpen(mix({ remainingLiters: 0 }))).toBe(false);
    expect(closedReason(mix({ remainingLiters: 0 }))).toBe('Usado completo');
    expect(closedReason(mix())).toBe('Se volvió a llenar');
    expect(closedReason(mix({ remainingLiters: 0, discarded: { at: '', user: null } }))).toBe(
      'Resto descartado',
    );
    expect(
      closedReason(mix({ remainingLiters: 0, voided: { at: '', reason: 'x', user: null } })),
    ).toBe('Anulado');
  });
});

describe('joinNumbers', () => {
  it('sorts and joins with «y»', () => {
    expect(joinNumbers([4, 1, 2])).toBe('1, 2 y 4');
    expect(joinNumbers([3, 1])).toBe('1 y 3');
    expect(joinNumbers([5])).toBe('5');
  });
});

describe('litersFromLevel', () => {
  it('takes the level from what the cylinder had', () => {
    expect(litersFromLevel(800, 550)).toBe(250);
    expect(litersFromLevel(800, 799.25)).toBe(0.75);
  });

  it('is 0 while the level is empty', () => {
    expect(litersFromLevel(800, null)).toBe(0);
  });
});

describe('describeCylinders', () => {
  it('adds up two fillings of the same cylinder', () => {
    expect(
      describeCylinders([
        { cylinder: 2, liters: 80 },
        { cylinder: 1, liters: 100 },
        { cylinder: 2, liters: 50 },
      ]),
    ).toBe('Cil. 1: 100 L, Cil. 2: 130 L');
  });
});
