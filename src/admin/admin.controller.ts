import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { ClientIp, CurrentUser } from '../auth/decorators.js';
import { Roles } from '../auth/roles.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { OrdersService } from '../orders/orders.service.js';
import {
  type ChangeOrderStatusInput,
  changeOrderStatusSchema,
  type ChangeUserStatusInput,
  changeUserStatusSchema,
  type ListAdminOrdersQuery,
  listAdminOrdersSchema,
  type ListAuditLogsQuery,
  listAuditLogsSchema,
  type ListUsersQuery,
  listUsersSchema,
} from './admin.schemas.js';
import { AdminService } from './admin.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

/** S06 - o controller inteiro e restrito ao MASTER. */
@Roles('MASTER')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly orders: OrdersService,
  ) {}

  @Get('orders')
  listOrders(
    @Query(new ZodValidationPipe(listAdminOrdersSchema))
    query: ListAdminOrdersQuery,
  ) {
    return this.admin.listOrders(query);
  }

  @Patch('orders/:id/status')
  changeOrderStatus(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(changeOrderStatusSchema))
    body: ChangeOrderStatusInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.orders.changeStatus(id, body.status, user.sub, ip);
  }

  @Get('users')
  listUsers(
    @Query(new ZodValidationPipe(listUsersSchema)) query: ListUsersQuery,
  ) {
    return this.admin.listUsers(query);
  }

  @Patch('users/:id/status')
  changeUserStatus(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(changeUserStatusSchema))
    body: ChangeUserStatusInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.admin.changeUserStatus(id, body, user.sub, ip);
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query(new ZodValidationPipe(listAuditLogsSchema))
    query: ListAuditLogsQuery,
  ) {
    return this.admin.listAuditLogs(query);
  }
}
