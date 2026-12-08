import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { uuidParam } from '../common/schemas.js';
import type { CatalogProduct } from '../products/products.service.js';
import type { MixApplicationResponse } from './mix-application.response.js';
import { MixApplicationsService } from './mix-applications.service.js';
import type { MixResponse } from './mix.response.js';
import {
  type CreateMix,
  type CreateMixApplication,
  createMixApplicationSchema,
  createMixSchema,
  type UpdateMix,
  type UpdateMixApplication,
  updateMixApplicationSchema,
  updateMixSchema,
  type VoidMix,
  voidMixSchema,
} from './mixes.schemas.js';
import {
  type GreenhouseCylinders,
  type MixDetail,
  MixesService,
} from './mixes.service.js';

/** Cylinders and their applications for «Fertilización» (PLAN §15). */
@Controller()
export class MixesController {
  constructor(
    private readonly mixes: MixesService,
    private readonly applications: MixApplicationsService,
  ) {}

  @Get('greenhouses/:greenhouseId/cylinders')
  cylinders(
    @Param('greenhouseId', { schema: uuidParam }) greenhouseId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<GreenhouseCylinders> {
    return this.mixes.cylinders(greenhouseId, user);
  }

  /** Products a filling can take, with their stock in the greenhouse. */
  @Get('greenhouses/:greenhouseId/mix-products')
  catalog(
    @Param('greenhouseId', { schema: uuidParam }) greenhouseId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CatalogProduct[]> {
    return this.mixes.catalog(greenhouseId, user);
  }

  /** «Llenar» a cylinder. */
  @Post('greenhouses/:greenhouseId/mixes')
  create(
    @Param('greenhouseId', { schema: uuidParam }) greenhouseId: string,
    @Body({ schema: createMixSchema }) body: CreateMix,
    @CurrentUser() user: AuthUser,
  ): Promise<MixResponse> {
    return this.mixes.create(greenhouseId, body, user);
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

  /** Newest first. */
  @Get('greenhouses/:greenhouseId/mix-applications')
  listApplications(
    @Param('greenhouseId', { schema: uuidParam }) greenhouseId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse[]> {
    return this.applications.list(greenhouseId, user);
  }

  @Post('greenhouses/:greenhouseId/mix-applications')
  createApplication(
    @Param('greenhouseId', { schema: uuidParam }) greenhouseId: string,
    @Body({ schema: createMixApplicationSchema }) body: CreateMixApplication,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse> {
    return this.applications.create(greenhouseId, body, user);
  }

  @Get('mix-applications/:id')
  findApplication(
    @Param('id', { schema: uuidParam }) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse> {
    return this.applications.findOne(id, user);
  }

  @Patch('mix-applications/:id')
  updateApplication(
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: updateMixApplicationSchema }) body: UpdateMixApplication,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse> {
    return this.applications.update(id, body, user);
  }

  /** Voids it and its logs; its liters go back to the cylinders. */
  @Post('mix-applications/:id/void')
  voidApplication(
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: voidMixSchema }) body: VoidMix,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse> {
    return this.applications.void(id, body.reason, user);
  }

  @Post('mix-applications/:id/restore')
  restoreApplication(
    @Param('id', { schema: uuidParam }) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MixApplicationResponse> {
    return this.applications.restore(id, user);
  }
}
