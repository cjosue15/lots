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

/** A 2 kg application of a log in cycle c1, and 20 kg of Nitrato in a Bungalows cylinder. */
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
    mixProduct: {
      mix: { id: 'm1', greenhouse: { id: 'g1', name: 'Bungalows' } },
    },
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

describe('CostsService with cylinders', () => {
  it('leaves cylinder fillings out of a cycle', async () => {
    const { prisma, service } = setup();
    prisma.stockMovement.findMany
      .mockReset()
      .mockResolvedValueOnce([movements[0]])
      .mockResolvedValueOnce(entries);

    const result = await service.cycle('c1');

    expect(prisma.stockMovement.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        AND: [
          { actionLogProduct: { actionLog: { cycleId: 'c1' } } },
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
      total: 10,
      products: [{ productId: 'p1', quantity: 2, cost: 10 }],
    });
  });

  it('puts what the cylinders took on their greenhouse in the report', async () => {
    const { service } = setup();

    const report = await service.report();

    expect(report.total).toBe(110);
    expect(report.cycles).toEqual([
      expect.objectContaining({
        cycle: expect.objectContaining({ id: 'c1', number: 2 }),
        lot: { id: 'l1', number: 4, greenhouse: 'Bungalows' },
        total: 10,
        applications: 1,
      }),
    ]);
    expect(report.cylinders).toEqual([
      { greenhouseId: 'g1', greenhouse: 'Bungalows', total: 100, fillings: 1 },
    ]);
    expect(report.categories).toEqual([
      expect.objectContaining({ name: 'Fertilizante', products: 1, cost: 110 }),
    ]);
  });
});
