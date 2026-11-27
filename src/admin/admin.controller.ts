import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiZodBody, ApiZodQuery } from '../common/openapi.js';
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
@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly orders: OrdersService,
  ) {}

  @ApiZodQuery(listAdminOrdersSchema)
  @Get('orders')
  listOrders(
    @Query(new ZodValidationPipe(listAdminOrdersSchema))
    query: ListAdminOrdersQuery,
  ) {
    return this.admin.listOrders(query);
  }

  @ApiZodBody(changeOrderStatusSchema)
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

  @ApiZodQuery(listUsersSchema)
  @Get('users')
  listUsers(
    @Query(new ZodValidationPipe(listUsersSchema)) query: ListUsersQuery,
  ) {
    return this.admin.listUsers(query);
  }

  @ApiZodBody(changeUserStatusSchema)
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

  @ApiZodQuery(listAuditLogsSchema)
  @Get('audit-logs')
  listAuditLogs(
    @Query(new ZodValidationPipe(listAuditLogsSchema))
    query: ListAuditLogsQuery,
  ) {
    return this.admin.listAuditLogs(query);
  }
}
