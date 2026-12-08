import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import { todayInPeru } from '../common/peru-date.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ProductsService } from '../products/products.service.js';
import { mixBalance } from './mix.response.js';
import { MixesService } from './mixes.service.js';

const engineer = {
  id: 'u1',
  role: 'employee',
  greenhouseIds: ['g1'],
} as AuthUser;
const admin = { id: 'a1', role: 'admin', greenhouseIds: null } as AuthUser;

const mixRow = (over: Record<string, unknown> = {}) => ({
  id: 'm1',
  cycleId: 'c1',
  date: new Date('2026-12-03T00:00:00Z'),
  waterLiters: 1000,
  notes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  user: { id: 'u1', displayName: 'Ana' },
  discardedAt: null,
  discardedBy: null,
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  products: [
    {
      productId: 'p1',
      kilos: 20,
      product: { name: 'Nitrato', unit: 'KG' },
    },
  ],
  actionLogs: [],
  ...over,
});

const activeCycle = {
  id: 'c1',
  status: 'ACTIVE',
  startDate: new Date('2026-11-01T00:00:00Z'),
  lot: { active: true, greenhouseId: 'g1' },
};

const changeableMix = (over: Record<string, unknown> = {}) => ({
  userId: 'u1',
  date: new Date('2026-12-03T00:00:00Z'),
  voidedAt: null,
  discardedAt: null,
  products: [{ productId: 'p1', kilos: 20 }],
  cycle: {
    startDate: new Date('2026-11-01T00:00:00Z'),
    endDate: null,
    lot: { greenhouseId: 'g1' },
  },
  _count: { actionLogs: 0 },
  ...over,
});

function setup() {
  const prisma = {
    cycle: { findUnique: vi.fn().mockResolvedValue(activeCycle) },
    action: { findFirst: vi.fn().mockResolvedValue({ id: 'fert' }) },
    product: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'p1',
          name: 'Nitrato',
          unit: 'KG',
          categories: [{ categoryId: 'cat' }],
        },
      ]),
    },
    productCategory: { findMany: vi.fn() },
    mix: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn((args: { data: unknown }) => ({ ...mixRow(), args })),
      update: vi.fn((args: unknown) => args),
    },
    stockMovement: { deleteMany: vi.fn((args: unknown) => args) },
    $transaction: vi.fn(),
  };
  const products = {
    applicationRows: vi.fn().mockResolvedValue([
      {
        productId: 'p1',
        product: 'Nitrato',
        dose: 20,
        doseUnit: 'KG',
        method: null,
        movement: { quantity: -20 },
      },
    ]),
    catalog: vi.fn(),
  };
  const service = new MixesService(
    prisma as unknown as PrismaService,
    products as unknown as ProductsService,
  );
  return { prisma, products, service };
}

const body = {
  date: '2026-12-03',
  waterLiters: 1000,
  products: [{ productId: 'p1', kilos: 20 }],
};

describe('mixBalance', () => {
  it('takes the liters of its applications from the water', () => {
    expect(mixBalance(1000, [150, 50.5, null], false)).toEqual({
      appliedLiters: 200.5,
      remainingLiters: 799.5,
    });
  });

  it('leaves nothing once discarded or voided, and never below zero', () => {
    expect(mixBalance(1000, [200], true).remainingLiters).toBe(0);
    expect(mixBalance(100, [120], false).remainingLiters).toBe(0);
  });
});

describe('MixesService.create', () => {
  it('takes the kilos from the lot greenhouse with MIX movements on its date', async () => {
    const { prisma, products, service } = setup();

    await service.create('c1', body, engineer);

    expect(products.applicationRows).toHaveBeenCalledWith(
      [{ productId: 'p1', dose: 20, doseUnit: 'KG', method: null }],
      '2026-12-03',
      'g1',
      new Set(),
    );
    const { data } = prisma.mix.create.mock.calls[0][0] as {
      data: {
        waterLiters: number;
        products: { create: Record<string, unknown>[] };
      };
    };
    expect(data.waterLiters).toBe(1000);
    expect(data.products.create[0]).toMatchObject({
      order: 0,
      kilos: 20,
      movement: {
        create: {
          type: 'MIX',
          quantity: -20,
          greenhouse: { connect: { id: 'g1' } },
        },
      },
    });
  });

  it('refuses while «Fertilización» is off in Plantilla', async () => {
    const { prisma, service } = setup();
    prisma.action.findFirst.mockResolvedValue(null);
    await expect(service.create('c1', body, engineer)).rejects.toThrow(
      ConflictException,
    );
  });

  it('refuses a closed cycle and a future date', async () => {
    const closed = setup();
    closed.prisma.cycle.findUnique.mockResolvedValue({
      ...activeCycle,
      status: 'CLOSED',
    });
    await expect(closed.service.create('c1', body, engineer)).rejects.toThrow(
      ConflictException,
    );

    const future = new Date(Date.now() + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(future > todayInPeru()).toBe(true);
    await expect(
      setup().service.create('c1', { ...body, date: future }, engineer),
    ).rejects.toThrow(BadRequestException);
  });

  it('only takes forMixes products measured by weight', async () => {
    const other = setup();
    other.prisma.product.findMany.mockResolvedValue([
      { id: 'p1', name: 'Bayfolan', unit: 'KG', categories: [] },
    ]);
    await expect(other.service.create('c1', body, engineer)).rejects.toThrow(
      'Bayfolan no es de la categoría de los preparados',
    );

    const liquid = setup();
    liquid.prisma.product.findMany.mockResolvedValue([
      {
        id: 'p1',
        name: 'SunOff',
        unit: 'L',
        categories: [{ categoryId: 'cat' }],
      },
    ]);
    await expect(liquid.service.create('c1', body, engineer)).rejects.toThrow(
      'SunOff no se mide en peso',
    );
  });

  it('refuses a lot of a greenhouse the engineer does not see', async () => {
    const { service } = setup();
    await expect(
      service.create('c1', body, { ...engineer, greenhouseIds: ['g2'] }),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('MixesService.update', () => {
  it('refuses a mix with applications in force', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      changeableMix({ _count: { actionLogs: 1 } }),
    );
    await expect(
      service.update('m1', { waterLiters: 800, notes: undefined }, engineer),
    ).rejects.toThrow(ConflictException);
  });

  it('refuses a discarded mix, even with no applications', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      changeableMix({ discardedAt: new Date() }),
    );
    await expect(
      service.update('m1', { waterLiters: 800, notes: undefined }, engineer),
    ).rejects.toThrow(ConflictException);
    await expect(service.void('m1', 'Error', engineer)).rejects.toThrow(
      ConflictException,
    );
  });

  it("lets an admin change someone else's mix, but not an engineer", async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(changeableMix({ userId: 'u2' }));
    await expect(
      service.update('m1', { waterLiters: 800, notes: undefined }, engineer),
    ).rejects.toThrow(ForbiddenException);

    prisma.mix.update.mockResolvedValue(mixRow({ waterLiters: 800 }));
    await expect(
      service.update('m1', { waterLiters: 800, notes: undefined }, admin),
    ).resolves.toMatchObject({ waterLiters: 800, remainingLiters: 800 });
  });

  it('moves the stock movements when the date changes', async () => {
    const { prisma, products, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(changeableMix());
    prisma.mix.update.mockResolvedValue(mixRow());

    await service.update(
      'm1',
      { date: '2026-12-04', notes: undefined },
      engineer,
    );

    expect(products.applicationRows).toHaveBeenCalledWith(
      [{ productId: 'p1', dose: 20, doseUnit: 'KG', method: null }],
      '2026-12-04',
      'g1',
      new Set(['p1']),
    );
    const args = prisma.mix.update.mock.calls[0][0] as {
      where: unknown;
      data: { products: { deleteMany: object } };
    };
    expect(args.where).toEqual({
      id: 'm1',
      voidedAt: null,
      discardedAt: null,
      actionLogs: { none: { voidedAt: null } },
    });
    expect(args.data.products.deleteMany).toEqual({});
  });

  it('turns an application that came in meanwhile into a conflict', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(changeableMix());
    prisma.mix.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'x',
      }),
    );
    await expect(
      service.update('m1', { waterLiters: 800, notes: undefined }, engineer),
    ).rejects.toThrow(ConflictException);
  });
});

describe('MixesService.void', () => {
  it('voids the mix and gives its kilos back to stock in one transaction', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(changeableMix());
    prisma.$transaction.mockResolvedValue([
      {},
      mixRow({ voidedAt: new Date(), voidReason: 'Error' }),
    ]);

    const result = await service.void('m1', 'Error', engineer);

    expect(prisma.stockMovement.deleteMany).toHaveBeenCalledWith({
      where: { mixProduct: { mixId: 'm1' } },
    });
    expect(result).toMatchObject({
      remainingLiters: 0,
      canEdit: false,
      canDiscard: false,
    });
  });
});

describe('MixesService.discard', () => {
  const withCycle = (over: Record<string, unknown> = {}) => ({
    ...mixRow(over),
    cycle: { lot: { greenhouseId: 'g1' } },
  });

  it('marks what is left as discarded', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(withCycle());
    prisma.mix.update.mockResolvedValue(
      mixRow({ discardedAt: new Date(), actionLogs: [{ mixLiters: 300 }] }),
    );

    const result = await service.discard('m1', engineer);

    expect(prisma.mix.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm1', voidedAt: null, discardedAt: null },
        data: expect.objectContaining({ discardedById: 'u1' }),
      }),
    );
    expect(result).toMatchObject({ appliedLiters: 300, remainingLiters: 0 });
  });

  it("lets an admin discard someone else's mix, but not an engineer", async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      withCycle({ user: { id: 'u2', displayName: 'Luis' } }),
    );
    await expect(service.discard('m1', engineer)).rejects.toThrow(
      ForbiddenException,
    );

    prisma.mix.update.mockResolvedValue(mixRow({ discardedAt: new Date() }));
    await expect(service.discard('m1', admin)).resolves.toMatchObject({
      remainingLiters: 0,
    });
  });

  it('refuses a mix already used up', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      withCycle({ actionLogs: [{ mixLiters: 1000 }] }),
    );
    await expect(service.discard('m1', engineer)).rejects.toThrow(
      'no queda nada por descartar',
    );
  });
});
