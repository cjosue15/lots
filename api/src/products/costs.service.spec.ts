import type { PrismaService } from '../prisma/prisma.service.js';
import { CostsService } from './costs.service.js';

const cycle = {
  id: 'c1',
  number: 2,
  status: 'ACTIVE',
  startDate: new Date('2026-11-01T00:00:00Z'),
  endDate: null,
  lot: { id: 'l1', number: 4, greenhouse: { name: 'Bungalows' } },
};

const product = (name: string, category: string) => ({
  name,
  unit: 'KG',
  ingredients: [],
  categories: [{ category: { id: category, name: category } }],
});

/** A 2 kg application of a log, and 20 kg of Nitrato in a mix, both in cycle c1. */
const movements = [
  {
    productId: 'p1',
    date: new Date('2026-12-02T00:00:00Z'),
    quantity: -2,
    product: product('Nitrato', 'Fertilizante'),
    actionLogProduct: { actionLog: { id: 'log1', cycle } },
    mixProduct: null,
  },
  {
    productId: 'p1',
    date: new Date('2026-12-03T00:00:00Z'),
    quantity: -20,
    product: product('Nitrato', 'Fertilizante'),
    actionLogProduct: null,
    mixProduct: { mix: { id: 'm1', cycle } },
  },
];

/** Nitrato came in at S/ 5 per kg. */
const entries = [
  {
    productId: 'p1',
    date: new Date('2026-11-01T00:00:00Z'),
    quantity: 100,
    unitCost: 5,
  },
];

function setup() {
  const prisma = {
    cycle: { findUnique: vi.fn().mockResolvedValue({ id: 'c1' }) },
    stockMovement: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce(movements)
        .mockResolvedValueOnce(entries),
    },
  };
  return {
    prisma,
    service: new CostsService(prisma as unknown as PrismaService),
  };
}

describe('CostsService with mixes', () => {
  it('adds what a mix took to its cycle, on the day it was prepared', async () => {
    const { prisma, service } = setup();

    const result = await service.cycle('c1');

    expect(prisma.stockMovement.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        AND: [
          {
            OR: [
              { actionLogProduct: { actionLog: { cycleId: 'c1' } } },
              { mixProduct: { mix: { cycleId: 'c1' } } },
            ],
          },
          {
            OR: [
              { type: 'APPLICATION', actionLogProductId: { not: null } },
              { type: 'MIX', mixProductId: { not: null } },
            ],
          },
        ],
      },
    });
    expect(result).toMatchObject({
      total: 110,
      products: [{ productId: 'p1', quantity: 22, cost: 110 }],
    });
  });

  it('counts a mix once as an application of its cycle in the report', async () => {
    const { service } = setup();

    const report = await service.report();

    expect(report.total).toBe(110);
    expect(report.cycles).toEqual([
      expect.objectContaining({
        cycle: expect.objectContaining({ id: 'c1', number: 2 }),
        lot: { id: 'l1', number: 4, greenhouse: 'Bungalows' },
        total: 110,
        applications: 2,
      }),
    ]);
    expect(report.categories).toEqual([
      expect.objectContaining({ name: 'Fertilizante', products: 1, cost: 110 }),
    ]);
  });
});
