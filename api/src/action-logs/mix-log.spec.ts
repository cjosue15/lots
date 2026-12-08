import { BadRequestException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ProductsService } from '../products/products.service.js';
import { ActionLogsService } from './action-logs.service.js';

const engineer = { id: 'u1', role: 'employee', greenhouseIds: ['g1'] } as AuthUser;
const mixDate = new Date('2026-12-03T00:00:00Z');

const savedRow = (over: Record<string, unknown> = {}) => ({
  id: 'log1',
  cycleId: 'c1',
  actionId: 'fert',
  name: 'Fertilización',
  date: new Date('2026-12-04T00:00:00Z'),
  details: null,
  notes: null,
  progress: null,
  mixLiters: 300,
  mix: { id: 'm1', date: mixDate },
  products: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  phase: null,
  action: { detailType: 'MIX_APPLICATION' },
  user: { id: 'u1', displayName: 'Ana' },
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  _count: { changes: 0 },
  ...over,
});

/** The mix as the lock reads it: 1000 L, 200 L already applied by another log. */
const lockedMix = (over: Record<string, unknown> = {}) => ({
  cycleId: 'c1',
  date: mixDate,
  waterLiters: 1000,
  voidedAt: null,
  discardedAt: null,
  actionLogs: [{ mixLiters: 200 }],
  ...over,
});

function setup(detailType = 'MIX_APPLICATION') {
  const tx = {
    $queryRaw: vi.fn(),
    mix: { findUnique: vi.fn().mockResolvedValue(lockedMix()) },
    actionLog: {
      create: vi.fn().mockResolvedValue(savedRow()),
      update: vi.fn().mockResolvedValue(savedRow({ _count: { changes: 1 } })),
    },
    actionLogChange: { create: vi.fn() },
  };
  const prisma = {
    cycle: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'c1',
        status: 'ACTIVE',
        startDate: new Date('2026-11-01T00:00:00Z'),
        lot: { active: true, greenhouseId: 'g1' },
      }),
    },
    action: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'fert',
        active: true,
        name: 'Fertilización',
        phaseId: null,
        detailType,
      }),
    },
    mix: { findUnique: vi.fn().mockResolvedValue({ date: mixDate }) },
    actionLog: { findUnique: vi.fn(), create: vi.fn().mockResolvedValue(savedRow()) },
    $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const products = { applicationRows: vi.fn().mockResolvedValue([]) };
  const service = new ActionLogsService(
    prisma as unknown as PrismaService,
    products as unknown as ProductsService,
  );
  return { prisma, tx, service };
}

const body = { actionId: 'fert', date: '2026-12-04', mixId: 'm1', mixLiters: 300 };

describe('ActionLogsService with a mix («Fertilización»)', () => {
  it('saves the liters with the mix locked, and returns them', async () => {
    const { tx, service } = setup();

    const result = await service.create('c1', body, engineer);

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.actionLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mixId: 'm1', mixLiters: 300 }),
      }),
    );
    expect(result.mix).toEqual({ id: 'm1', date: '2026-12-03', liters: 300 });
  });

  it('refuses more liters than the mix has left', async () => {
    const { tx, service } = setup();
    await expect(service.create('c1', { ...body, mixLiters: 900 }, engineer)).rejects.toThrow(
      'Del preparado quedan 800 L',
    );
    expect(tx.actionLog.create).not.toHaveBeenCalled();
  });

  it('asks for the mix and the liters', async () => {
    const { service } = setup();
    await expect(
      service.create('c1', { ...body, mixId: undefined }, engineer),
    ).rejects.toThrow('Elige el preparado');
    await expect(
      service.create('c1', { ...body, mixLiters: undefined }, engineer),
    ).rejects.toThrow('Escribe los litros aplicados');
  });

  it('refuses a mix on any other action', async () => {
    const { service } = setup('NONE');
    await expect(service.create('c1', body, engineer)).rejects.toThrow(BadRequestException);
  });

  it('checks the new liters against the balance without its own, and keeps them in history', async () => {
    const { prisma, tx, service } = setup();
    prisma.actionLog.findUnique.mockResolvedValue({
      ...savedRow(),
      userId: 'u1',
      mixId: 'm1',
      action: { detailType: 'MIX_APPLICATION' },
      cycle: {
        startDate: new Date('2026-11-01T00:00:00Z'),
        endDate: null,
        lot: { greenhouseId: 'g1' },
      },
    });

    await service.update('log1', { mixLiters: 500, notes: undefined }, engineer);

    expect(tx.mix.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          actionLogs: { where: { voidedAt: null, id: { not: 'log1' } }, select: { mixLiters: true } },
        }),
      }),
    );
    const change = tx.actionLogChange.create.mock.calls[0][0] as {
      data: { before: { mix: unknown }; after: { mix: unknown } };
    };
    expect(change.data.before.mix).toEqual({ date: '2026-12-03', liters: 300 });
    expect(change.data.after.mix).toEqual({ date: '2026-12-03', liters: 500 });
    expect(tx.actionLog.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mixLiters: 500 }) }),
    );
  });

  it('restores a voided log only if its liters still fit', async () => {
    const { prisma, tx, service } = setup();
    prisma.actionLog.findUnique.mockResolvedValue({
      userId: 'u1',
      cycleId: 'c1',
      date: new Date('2026-12-04T00:00:00Z'),
      mixId: 'm1',
      mixLiters: 300,
      voidedAt: new Date(),
      voidReason: 'Error',
      voidedBy: { displayName: 'Ana' },
      cycle: { lot: { greenhouse: { id: 'g1', name: 'Bungalows' } } },
      products: [],
    });
    tx.mix.findUnique.mockResolvedValue(lockedMix({ actionLogs: [{ mixLiters: 800 }] }));

    await expect(service.restore('log1', engineer)).rejects.toThrow('Del preparado quedan 200 L');
    expect(tx.actionLog.update).not.toHaveBeenCalled();
  });
});
