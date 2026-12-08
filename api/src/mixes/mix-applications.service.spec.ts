import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MixApplicationsService } from './mix-applications.service.js';

const engineer = {
  id: 'u1',
  role: 'employee',
  greenhouseIds: ['g1'],
} as AuthUser;

const day = (d: string) => new Date(`${d}T00:00:00Z`);

/** Cylinder 3 of Bungalows: 1000 L, 200 L taken by another application. */
const cylinder3 = {
  id: 'm3',
  greenhouseId: 'g1',
  cylinder: 3,
  date: day('2026-12-03'),
  createdAt: new Date('2026-12-03T10:00:00Z'),
  waterLiters: 1000,
  voidedAt: null,
  discardedAt: null,
  uses: [{ liters: 200 }],
};

const appRow = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  greenhouseId: 'g1',
  date: day('2026-12-04'),
  notes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  user: { id: 'u1', displayName: 'Ana' },
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  cylinders: [{ liters: 300, mix: { id: 'm3', cylinder: 3 } }],
  actionLogs: [
    { id: 'log1', cycle: { lot: { id: 'l1', number: 1 } } },
    { id: 'log2', cycle: { lot: { id: 'l2', number: 2 } } },
  ],
  ...over,
});

const lot = (n: number) => ({
  id: `l${n}`,
  number: n,
  cycles: [{ id: `c${n}`, startDate: day('2026-11-01') }],
});

function setup() {
  const prisma = {
    greenhouse: { findUnique: vi.fn().mockResolvedValue({ id: 'g1' }) },
    action: {
      findFirst: vi
        .fn()
        .mockResolvedValue({
          id: 'fert',
          name: 'Fertilización',
          phaseId: null,
        }),
    },
    lot: { findMany: vi.fn().mockResolvedValue([lot(1), lot(2)]) },
    mix: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([cylinder3]) // the fillings used
        .mockResolvedValueOnce([]), // newer fillings of their cylinders
    },
    mixApplication: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn().mockResolvedValue(appRow()),
      create: vi.fn().mockResolvedValue(appRow()),
      update: vi.fn((args: unknown) => args),
    },
    actionLog: {
      createMany: vi.fn(),
      deleteMany: vi.fn(),
      updateMany: vi.fn((args: unknown) => args),
    },
    actionLogChange: { createMany: vi.fn(), deleteMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: unknown) => unknown)(prisma)
      : Promise.all(arg as unknown[]),
  );
  const service = new MixApplicationsService(
    prisma as unknown as PrismaService,
  );
  return { prisma, service };
}

const body = {
  date: '2026-12-04',
  lotIds: ['l1', 'l2'],
  cylinders: [{ mixId: 'm3', liters: 300 }],
};

/** The changeable() read of application a1. */
const stored = (over: Record<string, unknown> = {}) => ({
  greenhouseId: 'g1',
  userId: 'u1',
  date: day('2026-12-04'),
  voidedAt: null,
  cylinders: [{ mixId: 'm3', liters: 300, mix: { cylinder: 3 } }],
  actionLogs: [1, 2].map((n) => ({
    id: `log${n}`,
    cycle: {
      id: `c${n}`,
      startDate: day('2026-11-01'),
      endDate: null,
      lot: { id: `l${n}`, number: n },
    },
  })),
  ...over,
});

describe('MixApplicationsService.create', () => {
  it('takes the liters and puts a log in each lot, with the cylinders locked', async () => {
    const { prisma, service } = setup();

    const result = await service.create('g1', body, engineer);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const { data } = prisma.mixApplication.create.mock.calls[0][0] as {
      data: {
        cylinders: { create: unknown[] };
        actionLogs: { create: Record<string, unknown>[] };
      };
    };
    expect(data.cylinders.create).toEqual([{ mixId: 'm3', liters: 300 }]);
    expect(data.actionLogs.create.map((log) => log.cycleId)).toEqual([
      'c1',
      'c2',
    ]);
    expect(data.actionLogs.create[0]).toMatchObject({
      actionId: 'fert',
      name: 'Fertilización',
    });
    expect(result).toMatchObject({
      liters: 300,
      cylinders: [{ mixId: 'm3', cylinder: 3, liters: 300 }],
      lots: [
        { id: 'l1', number: 1, logId: 'log1' },
        { id: 'l2', number: 2, logId: 'log2' },
      ],
    });
  });

  it('refuses more liters than the cylinder has left', async () => {
    const { prisma, service } = setup();
    await expect(
      service.create(
        'g1',
        { ...body, cylinders: [{ mixId: 'm3', liters: 900 }] },
        engineer,
      ),
    ).rejects.toThrow('Al cilindro 3 le quedan 800 L');
    expect(prisma.mixApplication.create).not.toHaveBeenCalled();
  });

  it('refuses a cylinder filled again since', async () => {
    const { prisma, service } = setup();
    prisma.mix.findMany
      .mockReset()
      .mockResolvedValueOnce([cylinder3])
      .mockResolvedValueOnce([
        { cylinder: 3, createdAt: new Date('2026-12-05T10:00:00Z') },
      ]);
    await expect(service.create('g1', body, engineer)).rejects.toThrow(
      'El cilindro 3 ya se volvió a llenar',
    );
  });

  it('refuses a lot without an active cycle or of another greenhouse', async () => {
    const { prisma, service } = setup();
    prisma.lot.findMany.mockResolvedValue([lot(1)]);
    await expect(service.create('g1', body, engineer)).rejects.toThrow(
      'Algún lote no es de este invernadero',
    );
  });

  it('refuses while «Fertilización» is off, and a greenhouse the engineer does not see', async () => {
    const off = setup();
    off.prisma.action.findFirst.mockResolvedValue(null);
    await expect(off.service.create('g1', body, engineer)).rejects.toThrow(
      ConflictException,
    );

    await expect(
      setup().service.create('g1', body, {
        ...engineer,
        greenhouseIds: ['g2'],
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('MixApplicationsService.update', () => {
  it('swaps lots and writes the change in the logs that stay', async () => {
    const { prisma, service } = setup();
    prisma.mixApplication.findUnique.mockResolvedValue(stored());
    prisma.lot.findMany.mockResolvedValue([lot(4)]);

    await service.update(
      'a1',
      {
        lotIds: ['l1', 'l4'],
        cylinders: [{ mixId: 'm3', liters: 250 }],
        notes: undefined,
      },
      engineer,
    );

    // Lot 2 leaves: its log goes.
    expect(prisma.actionLog.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['log2'] } },
    });
    // Lot 4 joins: it gets a log.
    expect(prisma.actionLog.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ cycleId: 'c4', mixApplicationId: 'a1' }),
      ],
    });
    // Lot 1 stays and keeps the history.
    expect(prisma.actionLogChange.createMany).toHaveBeenCalledWith({
      data: [
        {
          actionLogId: 'log1',
          userId: 'u1',
          before: {
            mix: {
              liters: 300,
              cylinders: [{ cylinder: 3, liters: 300 }],
              lots: [1, 2],
            },
          },
          after: {
            mix: {
              liters: 250,
              cylinders: [{ cylinder: 3, liters: 250 }],
              lots: [1, 4],
            },
          },
        },
      ],
    });
  });

  it('does not count its own liters against the balance', async () => {
    const { prisma, service } = setup();
    prisma.mixApplication.findUnique.mockResolvedValue(stored());
    // Only the other application's 200 L count: 800 L are left for this one.
    await service.update(
      'a1',
      { cylinders: [{ mixId: 'm3', liters: 800 }], notes: undefined },
      engineer,
    );
    const where = (
      prisma.mix.findMany.mock.calls[0][0] as {
        select: { uses: { where: { applicationId: unknown } } };
      }
    ).select.uses.where;
    expect(where.applicationId).toEqual({ not: 'a1' });
  });

  it("refuses someone else's application and a voided one", async () => {
    const other = setup();
    other.prisma.mixApplication.findUnique.mockResolvedValue(
      stored({ userId: 'u2' }),
    );
    await expect(
      other.service.update('a1', { notes: undefined }, engineer),
    ).rejects.toThrow(ForbiddenException);

    const voided = setup();
    voided.prisma.mixApplication.findUnique.mockResolvedValue(
      stored({ voidedAt: new Date() }),
    );
    await expect(
      voided.service.update('a1', { notes: undefined }, engineer),
    ).rejects.toThrow('La aplicación está anulada');
  });
});

describe('MixApplicationsService.void and restore', () => {
  it('voids the application and its logs together', async () => {
    const { prisma, service } = setup();
    prisma.mixApplication.findUnique.mockResolvedValue(stored());
    prisma.mixApplication.update.mockResolvedValue(
      appRow({ voidedAt: new Date(), voidReason: 'Error' }),
    );

    const result = await service.void('a1', 'Error', engineer);

    expect(prisma.actionLog.updateMany).toHaveBeenCalledWith({
      where: { mixApplicationId: 'a1', voidedAt: null },
      data: expect.objectContaining({ voidReason: 'Error', voidedById: 'u1' }),
    });
    expect(result).toMatchObject({ canEdit: false, canRestore: true });
  });

  it('restores it only while its liters still fit, keeping the void in each log', async () => {
    const voided = {
      greenhouseId: 'g1',
      userId: 'u1',
      date: day('2026-12-04'),
      voidedAt: new Date('2026-12-05T12:00:00Z'),
      voidReason: 'Error',
      voidedBy: { displayName: 'Ana' },
      cylinders: [{ mixId: 'm3', liters: 300 }],
      actionLogs: [{ id: 'log1' }, { id: 'log2' }],
    };
    const { prisma, service } = setup();
    prisma.mixApplication.findUnique.mockResolvedValue(voided);

    await service.restore('a1', engineer);

    expect(prisma.actionLogChange.createMany).toHaveBeenCalledWith({
      data: ['log1', 'log2'].map((actionLogId) => ({
        actionLogId,
        userId: 'u1',
        before: {
          voided: {
            at: '2026-12-05T12:00:00.000Z',
            reason: 'Error',
            user: 'Ana',
          },
        },
        after: { voided: null },
      })),
    });

    const full = setup();
    full.prisma.mixApplication.findUnique.mockResolvedValue({
      ...voided,
      cylinders: [{ mixId: 'm3', liters: 900 }],
    });
    await expect(full.service.restore('a1', engineer)).rejects.toThrow(
      'Al cilindro 3 le quedan 800 L',
    );
  });
});
