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
  greenhouseId: 'g1',
  cylinder: 3,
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
  uses: [],
  ...over,
});

const greenhouse = { id: 'g1', name: 'Bungalows', cylinders: 9 };

const changeableMix = (over: Record<string, unknown> = {}) => ({
  greenhouseId: 'g1',
  userId: 'u1',
  date: new Date('2026-12-03T00:00:00Z'),
  voidedAt: null,
  discardedAt: null,
  products: [{ productId: 'p1', kilos: 20 }],
  _count: { uses: 0 },
  ...over,
});

function setup() {
  const prisma = {
    greenhouse: { findUnique: vi.fn().mockResolvedValue(greenhouse) },
    action: { findFirst: vi.fn().mockResolvedValue({ id: 'fert' }) },
    lot: { findMany: vi.fn().mockResolvedValue([]) },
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
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn((args: { data: unknown }) => ({ ...mixRow(), args })),
      update: vi.fn((args: unknown) => args),
    },
    stockMovement: { deleteMany: vi.fn((args: unknown) => args) },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => unknown)(prisma)
      : Promise.all(arg as unknown[]),
  );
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
    greenhouseCatalog: vi.fn(),
  };
  const service = new MixesService(
    prisma as unknown as PrismaService,
    products as unknown as ProductsService,
  );
  return { prisma, products, service };
}

const body = {
  cylinder: 3,
  date: '2026-12-03',
  waterLiters: 1000,
  products: [{ productId: 'p1', kilos: 20 }],
};

describe('mixBalance', () => {
  it('takes the liters of its applications from the water', () => {
    expect(mixBalance(1000, [150, 50.5], false)).toEqual({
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
  it('takes the kilos from the greenhouse with MIX movements on its date', async () => {
    const { prisma, products, service } = setup();

    await service.create('g1', body, engineer);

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
    expect(data).toMatchObject({
      greenhouseId: 'g1',
      cylinder: 3,
      waterLiters: 1000,
    });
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
    await expect(service.create('g1', body, engineer)).rejects.toThrow(
      ConflictException,
    );
  });

  it('refuses a cylinder the greenhouse does not have, and a future date', async () => {
    await expect(
      setup().service.create('g1', { ...body, cylinder: 10 }, engineer),
    ).rejects.toThrow('Bungalows tiene 9 cilindros');

    const future = new Date(Date.now() + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(future > todayInPeru()).toBe(true);
    await expect(
      setup().service.create('g1', { ...body, date: future }, engineer),
    ).rejects.toThrow(BadRequestException);
  });

  it('only takes forMixes products measured by weight', async () => {
    const other = setup();
    other.prisma.product.findMany.mockResolvedValue([
      { id: 'p1', name: 'Bayfolan', unit: 'KG', categories: [] },
    ]);
    await expect(other.service.create('g1', body, engineer)).rejects.toThrow(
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
    await expect(liquid.service.create('g1', body, engineer)).rejects.toThrow(
      'SunOff no se mide en peso',
    );
  });

  it('refuses a greenhouse the engineer does not see', async () => {
    const { service } = setup();
    await expect(
      service.create('g1', body, { ...engineer, greenhouseIds: ['g2'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses a cylinder with mix left, and a date before its last filling', async () => {
    const full = setup();
    full.prisma.mix.findFirst.mockResolvedValue(
      mixRow({ uses: [{ liters: 400 }] }),
    );
    await expect(full.service.create('g1', body, engineer)).rejects.toThrow(
      'Al cilindro 3 todavía le queda mezcla',
    );
    expect(full.prisma.mix.create).not.toHaveBeenCalled();

    const earlier = setup();
    earlier.prisma.mix.findFirst.mockResolvedValue(
      mixRow({
        date: new Date('2026-12-05T00:00:00Z'),
        discardedAt: new Date(),
      }),
    );
    await expect(earlier.service.create('g1', body, engineer)).rejects.toThrow(
      'el nuevo llenado no puede ser anterior',
    );
  });

  it('fills a cylinder again once its last filling is used up or discarded', async () => {
    const { prisma, service } = setup();
    prisma.mix.findFirst.mockResolvedValue(
      mixRow({
        date: new Date('2026-12-01T00:00:00Z'),
        uses: [{ liters: 1000 }],
      }),
    );
    await service.create('g1', body, engineer);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.mix.create).toHaveBeenCalled();
  });
});

describe('MixesService.cylinders', () => {
  it('shows each cylinder with its current filling, and the rest as previous', async () => {
    const { prisma, service } = setup();
    prisma.greenhouse.findUnique.mockResolvedValue({
      ...greenhouse,
      cylinders: 3,
    });
    prisma.mix.findMany.mockResolvedValue([
      mixRow({ id: 'new', cylinder: 1, uses: [{ liters: 400 }] }),
      mixRow({ id: 'old', cylinder: 1, uses: [{ liters: 1000 }] }),
      mixRow({ id: 'used', cylinder: 2, uses: [{ liters: 1000 }] }),
    ]);

    const result = await service.cylinders('g1', engineer);

    expect(result.cylinders.map((c) => [c.number, c.mix?.id ?? null])).toEqual([
      [1, 'new'],
      [2, null],
      [3, null],
    ]);
    expect(result.cylinders[0].mix?.remainingLiters).toBe(600);
    expect(result.previous.map((m) => m.id)).toEqual(['old', 'used']);
  });
});

describe('MixesService.update', () => {
  it('refuses a mix with applications in force', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      changeableMix({ _count: { uses: 1 } }),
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
      uses: { none: { application: { voidedAt: null } } },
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
  const withCycle = mixRow;

  it('marks what is left as discarded', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(withCycle());
    prisma.mix.update.mockResolvedValue(
      mixRow({ discardedAt: new Date(), uses: [{ liters: 300 }] }),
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

  it("lets anyone of the greenhouse discard someone else's mix", async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      withCycle({ user: { id: 'u2', displayName: 'Luis' } }),
    );
    prisma.mix.update.mockResolvedValue(mixRow({ discardedAt: new Date() }));
    await expect(service.discard('m1', engineer)).resolves.toMatchObject({
      remainingLiters: 0,
    });

    await expect(
      service.discard('m1', { ...engineer, greenhouseIds: ['g2'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses a mix already used up', async () => {
    const { prisma, service } = setup();
    prisma.mix.findUnique.mockResolvedValue(
      withCycle({ uses: [{ liters: 1000 }] }),
    );
    await expect(service.discard('m1', engineer)).rejects.toThrow(
      'no queda nada por descartar',
    );
  });
});
