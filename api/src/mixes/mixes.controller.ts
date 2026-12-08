import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { uuidParam } from '../common/schemas.js';
import type { CatalogProduct } from '../products/products.service.js';
import type { MixResponse } from './mix.response.js';
import {
  type CreateMix,
  createMixSchema,
  type UpdateMix,
  updateMixSchema,
  type VoidMix,
  voidMixSchema,
} from './mixes.schemas.js';
import {
  type CycleMixes,
  type MixDetail,
  MixesService,
} from './mixes.service.js';

/** Mixes for «Fertilización» (PLAN §15). */
@Controller()
export class MixesController {
  constructor(private readonly mixes: MixesService) {}

  @Get('cycles/:cycleId/mixes')
  list(
    @Param('cycleId', { schema: uuidParam }) cycleId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CycleMixes> {
    return this.mixes.list(cycleId, user);
  }

  /** Products a mix can take, with their stock in the lot's greenhouse. */
  @Get('lots/:lotId/mix-products')
  catalog(
    @Param('lotId', { schema: uuidParam }) lotId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CatalogProduct[]> {
    return this.mixes.catalog(lotId, user);
  }

  @Post('cycles/:cycleId/mixes')
  create(
    @Param('cycleId', { schema: uuidParam }) cycleId: string,
    @Body({ schema: createMixSchema }) body: CreateMix,
    @CurrentUser() user: AuthUser,
  ): Promise<MixResponse> {
    return this.mixes.create(cycleId, body, user);
  }

  @Get('mixes/:id')
  findOne(
    @Param('id', { schema: uuidParam }) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MixDetail> {
    return this.mixes.findOne(id, user);
  }

  @Patch('mixes/:id')
  update(
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: updateMixSchema }) body: UpdateMix,
    @CurrentUser() user: AuthUser,
  ): Promise<MixResponse> {
    return this.mixes.update(id, body, user);
  }

  /** «Descartar resto». */
  @Post('mixes/:id/discard')
  discard(
    @Param('id', { schema: uuidParam }) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MixResponse> {
    return this.mixes.discard(id, user);
  }

  /** Voids it instead of deleting it; its kilos go back to stock. */
  @Post('mixes/:id/void')
  void(
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: voidMixSchema }) body: VoidMix,
    @CurrentUser() user: AuthUser,
  ): Promise<MixResponse> {
    return this.mixes.void(id, body.reason, user);
  }
}
