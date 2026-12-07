import { describe, expect, it } from 'vitest';
import { DetailType } from '../generated/prisma/client.js';
import { detailSchemas, progressSchema } from './action-logs.schemas.js';

describe('detailSchemas', () => {
  it('requires the sprayer of a fumigación', () => {
    const spray = detailSchemas[DetailType.SPRAY];
    expect(spray.safeParse({}).success).toBe(false);
    expect(spray.safeParse({ sprayer: 'HOSE' }).success).toBe(false);
    expect(spray.safeParse({ sprayer: 'BACKPACK' }).data).toEqual({
      sprayer: 'BACKPACK',
    });
    expect(spray.safeParse({ sprayer: 'MOTOR' }).success).toBe(true);
  });

  it('keeps every other detail optional', () => {
    for (const type of Object.values(DetailType).filter(
      (t) => t !== DetailType.SPRAY,
    )) {
      expect(detailSchemas[type].safeParse({}).success).toBe(true);
    }
  });
});

describe('progressSchema', () => {
  it('stores a finished action (100 or null) as null', () => {
    expect(progressSchema.parse(100)).toBeNull();
    expect(progressSchema.parse(null)).toBeNull();
    expect(progressSchema.parse(30)).toBe(30);
  });

  it('only takes whole numbers from 1 to 100', () => {
    for (const value of [0, 101, 12.5, -5]) {
      expect(progressSchema.safeParse(value).success).toBe(false);
    }
  });
});
