import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { stockTransferSchema } from './products.schemas.js';
import { type ProductDetail, ProductsService } from './products.service.js';

const FROM = '11111111-1111-4111-8111-111111111111';
const TO = '22222222-2222-4222-8222-222222222222';

const admin = { id: 'u1', role: 'admin', greenhouseIds: null } as AuthUser;
/** Sees only the origin: may send to a greenhouse they don't see. */
const engineer = {
  id: 'u1',
  role: 'employee',
  greenhouseIds: [FROM],
} as AuthUser;
const elsewhere = {
  id: 'u2',
  role: 'employee',
  greenhouseIds: [TO],
} as AuthUser;

/** `onDate` and `now` are the origin's stock on the transfer day and today. */
function setup({ onDate = 20, now = 20 } = {}) {
  const prisma = {
    product: { findUnique: vi.fn().mockResolvedValue({ id: 'p1', unit: 'L' }) },
    greenhouse: { count: vi.fn().mockResolvedValue(1) },
    stockMovement: {
      // No initial count in either greenhouse.
      groupBy: vi.fn().mockResolvedValue([]),
      aggregate: vi.fn(({ where }: { where: { date?: unknown } }) =>
        Promise.resolve({ _sum: { quantity: where.date ? onDate : now } }),
      ),
      createMany: vi.fn().mockResolvedValue({ count: 2 }),
      findFirst: vi.fn().mockResolvedValue({ greenhouseId: FROM }),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
  };
  const service = new ProductsService(prisma as unknown as PrismaService);
  vi.spyOn(service, 'detail').mockResolvedValue({ id: 'p1' } as ProductDetail);
  return { prisma, service };
}

const body = (quantity: number) => ({
  fromGreenhouseId: FROM,
  toGreenhouseId: TO,
  quantity,
  date: '2026-11-30',
  reason: undefined,
});

describe('ProductsService.transfer', () => {
  it('takes the quantity out of the origin and puts it in the destination, under one id', async () => {
    const { prisma, service } = setup();

    await service.transfer('p1', body(5), engineer);

    const [[{ data }]] = prisma.stockMovement.createMany.mock.calls as [
      [
        {
          data: {
            greenhouseId: string;
            quantity: number;
            transferId: string;
            type: string;
          }[];
        },
      ],
    ];
    expect(data).toMatchObject([
      { greenhouseId: FROM, quantity: -5, type: 'TRANSFER', userId: 'u1' },
      { greenhouseId: TO, quantity: 5, type: 'TRANSFER', userId: 'u1' },
    ]);
    expect(data[0].transferId).toBeTruthy();
    expect(data[0].transferId).toBe(data[1].transferId);
    // No price: it doesn't touch the average cost.
    expect(data[0]).not.toHaveProperty('unitCost');
  });

  it('refuses sending from a greenhouse the engineer does not see', async () => {
    const { prisma, service } = setup();
    await expect(service.transfer('p1', body(5), elsewhere)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('allows moving everything there is', async () => {
    const { prisma, service } = setup({ onDate: 5, now: 5 });
    await service.transfer('p1', body(5), admin);
    expect(prisma.stockMovement.createMany).toHaveBeenCalled();
  });

  it('refuses more than the origin has now, even if it had it that day', async () => {
    const { prisma, service } = setup({ onDate: 20, now: 3 });
    await expect(service.transfer('p1', body(5), admin)).rejects.toThrow(
      new BadRequestException(
        'En el invernadero de origen solo hay 3 L; no se puede transferir más',
      ),
    );
    expect(prisma.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('refuses more than the origin had that day', async () => {
    const { service } = setup({ onDate: 2, now: 20 });
    await expect(service.transfer('p1', body(5), admin)).rejects.toThrow(
      'solo hay 2 L',
    );
  });

  it('refuses when the origin has no stock', async () => {
    const { service } = setup({ onDate: 0, now: 0 });
    await expect(service.transfer('p1', body(1), admin)).rejects.toThrow(
      'En el invernadero de origen no hay stock para transferir',
    );
  });
});

describe('ProductsService.voidTransfer', () => {
  it('removes both movements of the transfer', async () => {
    const { prisma, service } = setup();
    await service.voidTransfer('p1', 't1', engineer);
    expect(prisma.stockMovement.deleteMany).toHaveBeenCalledWith({
      where: { productId: 'p1', transferId: 't1', type: 'TRANSFER' },
    });
  });

  it('fails when there is nothing to void', async () => {
    const { prisma, service } = setup();
    prisma.stockMovement.findFirst.mockResolvedValue(null);
    await expect(service.voidTransfer('p1', 't1', admin)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('is only voided from the origin side', async () => {
    const { prisma, service } = setup();
    await expect(service.voidTransfer('p1', 't1', elsewhere)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.stockMovement.deleteMany).not.toHaveBeenCalled();
  });
});

describe('stockTransferSchema', () => {
  it('needs two different greenhouses', () => {
    const result = stockTransferSchema.safeParse({
      ...body(5),
      toGreenhouseId: FROM,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(
      'El origen y el destino deben ser distintos',
    );
  });
});
