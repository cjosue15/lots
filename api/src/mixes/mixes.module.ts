import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module.js';
import { MixesController } from './mixes.controller.js';
import { MixesService } from './mixes.service.js';
import { MixApplicationsService } from './mix-applications.service.js';

@Module({
  imports: [ProductsModule],
  controllers: [MixesController],
  providers: [MixesService, MixApplicationsService],
})
export class MixesModule {}
