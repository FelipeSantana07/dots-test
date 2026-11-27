import { Module } from '@nestjs/common';
import { OrdersExpirationJob } from './orders-expiration.job.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, OrdersExpirationJob],
  exports: [OrdersService],
})
export class OrdersModule {}
