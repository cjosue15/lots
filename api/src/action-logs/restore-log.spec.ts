import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ProductsService } from '../products/products.service.js';
import { ActionLogsService } from './action-logs.service.js';

const engineer = { id: 'u1', role: 'employee', greenhouseIds: ['g1'] } as AuthUser;
const admin = { id: 'a1', role: 'admin', greenhouseIds: null } as AuthUser;
const notVoided = {
  userId: 'u1',
  voidedAt: null,
  cycle: { lot: { greenhouse: { id: 'g1', name: 'Bungalows' } } },
};
const date = new Date('2026-11-20T00:00:00Z');

const voidedLog = (userId = 'u1') => ({
  userId,
  date,
  voidedAt: new Date('2026-11-27T15:00:00Z'),
  voidReason: 'Lote equivocado',
  voidedBy: { displayName: 'Ana' },
  cycle: { lot: { greenhouse: { id: 'g1', name: 'Bungalows' } } },
  products: [
    { id: 'lp1', productId: 'p1', dose: 2, doseUnit: 'L', method: 'SYSTEM' },
    // From before the catalog: no stock.
    { id: 'lp2', productId: null, dose: 1, doseUnit: 'L', method: 'SYSTEM' },
    { id: 'lp3', productId: 'p3', dose: null, doseUnit: null, method: 'SYSTEM' },
  ],
});

const restoredRow = {
  id: 'log1',
  cycleId: 'c1',
  actionId: 'x',
  name: 'Riego',
  date,
  details: null,
  notes: null,
  products: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  phase: null,
  action: { detailType: 'IRRIGATION_MIX' },
  user: { id: 'u1', displayName: 'Ana' },
  voidedAt: null,
  voidReason: null,
  voidedBy: null,
  _count: { changes: 1 },
};

function setup(log: ReturnType<typeof voidedLog> | typeof notVoided | null) {
  const prisma = {
    actionLog: {
      findUnique: vi.fn().mockResolvedValue(log),
      update: vi.fn((args: unknown) => args),
    },
    actionLogChange: { create: vi.fn((args: unknown) => args) },
    stockMovement: { createMany: vi.fn((args: unknown) => args) },
    $transaction: vi.fn().mockResolvedValue([{}, restoredRow, {}]),
  };
  const products = {
    applicationRows: vi.fn().mockResolvedValue([
      { productId: 'p1', product: 'Bayfolan', movement: { quantity: -2 } },
      { productId: 'p3', product: 'Urea', movement: null },
    ]),
    stockAndUnits: vi.fn(),
  };
  const service = new ActionLogsService(
    prisma as unknown as PrismaService,
    products as unknown as ProductsService,
  );
  return { prisma, products, service };
}

describe('ActionLogsService.restore', () => {
  it('restores the log, takes its catalog products from stock again and records the void', async () => {
    const { prisma, products, service } = setup(voidedLog());

    const result = await service.restore('log1', engineer);

    expect(products.applicationRows).toHaveBeenCalledWith(
      [
        { productId: 'p1', dose: 2, doseUnit: 'L', method: 'SYSTEM' },
        { productId: 'p3', dose: null, doseUnit: null, method: 'SYSTEM' },
      ],
      '2026-11-20',
      'g1',
      new Set(['p1', 'p3']),
    );
    expect(prisma.stockMovement.createMany).toHaveBeenCalledWith({
      data: [
        {
          type: 'APPLICATION',
          date,
          quantity: -2,
          productId: 'p1',
          greenhouseId: 'g1',
          actionLogProductId: 'lp1',
          userId: 'u1',
        },
      ],
    });
    expect(prisma.actionLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'log1', voidedAt: { not: null } },
        data: { voidedAt: null, voidedById: null, voidReason: null },
      }),
    );
    expect(prisma.actionLogChange.create).toHaveBeenCalledWith({
      data: {
        actionLogId: 'log1',
        userId: 'u1',
        before: {
          voided: { at: '2026-11-27T15:00:00.000Z', reason: 'Lote equivocado', user: 'Ana' },
        },
        after: { voided: null },
      },
    });
    expect(result.voided).toBeNull();
    expect(result.canEdit).toBe(true);
    expect(result.canRestore).toBe(false);
  });

  it("lets an admin restore someone else's log, but not an engineer", async () => {
    await expect(setup(voidedLog('u2')).service.restore('log1', engineer)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(setup(voidedLog('u2')).service.restore('log1', admin)).resolves.toBeDefined();
  });

  it('refuses a log of a greenhouse the engineer does not see', async () => {
    const outsider = { ...engineer, greenhouseIds: ['g2'] };
    await expect(setup(voidedLog()).service.restore('log1', outsider)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('refuses a log that is not voided', async () => {
    const { service } = setup(notVoided);
    await expect(service.restore('log1', engineer)).rejects.toThrow(ConflictException);
  });

  it('reports a simultaneous restore as a conflict', async () => {
    const { prisma, service } = setup(voidedLog());
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', { code: 'P2025', clientVersion: 'x' }),
    );
    await expect(service.restore('log1', engineer)).rejects.toThrow(ConflictException);
  });
});

describe('ActionLogsService.restorePreview', () => {
  it('lists the products that would end below zero, without blocking', async () => {
    const { products, service } = setup(voidedLog());
    products.stockAndUnits.mockResolvedValue(new Map([['p1', { unit: 'L', stock: 1.5 }]]));

    await expect(service.restorePreview('log1', engineer)).resolves.toEqual({
      greenhouse: 'Bungalows',
      shortages: [{ productId: 'p1', product: 'Bayfolan', unit: 'L', stock: 1.5, after: -0.5 }],
    });
    expect(products.stockAndUnits).toHaveBeenCalledWith(['p1'], 'g1');
  });

  it('lists nothing when the stock covers it', async () => {
    const { products, service } = setup(voidedLog());
    products.stockAndUnits.mockResolvedValue(new Map([['p1', { unit: 'L', stock: 2 }]]));

    await expect(service.restorePreview('log1', engineer)).resolves.toEqual({
      greenhouse: 'Bungalows',
      shortages: [],
    });
  });

  it('adds up a product that appears in several rows', async () => {
    const { products, service } = setup(voidedLog());
    products.applicationRows.mockResolvedValue([
      { productId: 'p1', product: 'Bayfolan', movement: { quantity: -2 } },
      { productId: 'p1', product: 'Bayfolan', movement: { quantity: -1 } },
    ]);
    products.stockAndUnits.mockResolvedValue(new Map([['p1', { unit: 'L', stock: 2.5 }]]));

    const preview = await service.restorePreview('log1', engineer);
    expect(preview.shortages).toEqual([
      { productId: 'p1', product: 'Bayfolan', unit: 'L', stock: 2.5, after: -0.5 },
    ]);
  });

  it('follows the same rules as restoring', async () => {
    await expect(setup(voidedLog('u2')).service.restorePreview('log1', engineer)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      setup(notVoided).service.restorePreview('log1', engineer),
    ).rejects.toThrow(ConflictException);
  });
});
