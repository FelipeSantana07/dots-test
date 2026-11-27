import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../auth/auth.types.js';
import { ClientIp, CurrentUser } from '../auth/decorators.js';
import { Roles } from '../auth/roles.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  type CreateOrderInput,
  createOrderSchema,
  idempotencyKeySchema,
  type ListOrdersQuery,
  listOrdersSchema,
  ORDER_LIMITS,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

/** Compra e exclusiva de clientes: o MASTER administra, nao compra. */
@Roles('CUSTOMER')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  // S17 - no maximo 5 pedidos por minuto por usuario
  @Throttle({ default: { limit: ORDER_LIMITS.ordersPerMinute, ttl: 60_000 } })
  @Post()
  async create(
    // @Headers nao aceita pipes no Nest: a validacao e feita logo abaixo
    @Headers('idempotency-key') rawIdempotencyKey: unknown,
    @Body(new ZodValidationPipe(createOrderSchema)) body: CreateOrderInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const idempotencyKey = new ZodValidationPipe(
      idempotencyKeySchema,
    ).transform(rawIdempotencyKey);
    const result = await this.orders.create(user.sub, idempotencyKey, body, ip);
    // Replay devolve 200 + header; criacao nova devolve 201
    void reply.status(result.replayed ? 200 : 201);
    if (result.replayed) void reply.header('Idempotent-Replayed', 'true');
    return result.order;
  }

  @Get()
  list(
    @Query(new ZodValidationPipe(listOrdersSchema)) query: ListOrdersQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.listForUser(user.sub, query);
  }

  @Get(':id')
  findOne(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return this.orders.findForUser(user.sub, id);
  }

  @Post(':id/pay')
  @HttpCode(200)
  pay(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.orders.pay(user.sub, id, ip);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.orders.cancelForUser(user.sub, id, ip);
  }
}
