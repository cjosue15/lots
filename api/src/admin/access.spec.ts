import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { setAccessSchema } from './admin.schemas.js';
import { AdminService } from './admin.service.js';

function setup() {
  const prisma = {
    greenhouse: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'b', name: 'Bungalows' },
        { id: 'c', name: 'Carmen Alto' },
        { id: 'd', name: 'El Dorado' },
      ]),
      count: vi.fn().mockResolvedValue(1),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([
        { email: 'Hector@x.com', displayName: 'Héctor' },
        { email: 'saul@x.com', displayName: 'Saúl' },
      ]),
    },
    greenhouseAccess: {
      findMany: vi.fn().mockResolvedValue([
        { email: 'hector@x.com', greenhouseId: 'c' },
        { email: 'saul@x.com', greenhouseId: 'd' },
        { email: 'saul@x.com', greenhouseId: 'b' },
        { email: 'wilmer@x.com', greenhouseId: 'd' },
      ]),
      deleteMany: vi.fn((args: unknown) => args),
      createMany: vi.fn((args: unknown) => args),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  return {
    prisma,
    service: new AdminService(prisma as unknown as PrismaService),
  };
}

describe('AdminService.access', () => {
  it('lists signed-in users and emails assigned before their first login', async () => {
    const { service } = setup();
    const { people } = await service.access();
    expect(people).toEqual([
      { email: 'hector@x.com', displayName: 'Héctor', greenhouseIds: ['c'] },
      { email: 'saul@x.com', displayName: 'Saúl', greenhouseIds: ['b', 'd'] },
      { email: 'wilmer@x.com', displayName: null, greenhouseIds: ['d'] },
    ]);
  });

  it("replaces a person's greenhouses", async () => {
    const { prisma, service } = setup();
    await service.setAccess({
      email: 'wilmer@x.com',
      greenhouseIds: ['d', 'd'],
    });
    expect(prisma.greenhouseAccess.deleteMany).toHaveBeenCalledWith({
      where: { email: 'wilmer@x.com' },
    });
    expect(prisma.greenhouseAccess.createMany).toHaveBeenCalledWith({
      data: [{ email: 'wilmer@x.com', greenhouseId: 'd' }],
    });
  });

  it('refuses a greenhouse that does not exist', async () => {
    const { prisma, service } = setup();
    prisma.greenhouse.count.mockResolvedValue(0);
    await expect(service.setAccess({ email: 'a@x.com', greenhouseIds: ['zzz'] })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('stores emails in lowercase', () => {
    expect(
      setAccessSchema.parse({
        email: ' Wilmer@InvernaderoOroVerde.com ',
        greenhouseIds: [],
      }).email,
    ).toBe('wilmer@invernaderooroverde.com');
  });
});
