import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { TokenService } from '../auth/token.service.js';
import { paginate } from '../common/pagination.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import { toOrderResponse } from '../orders/order.mapper.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ChangeUserStatusInput,
  ListAdminOrdersQuery,
  ListAuditLogsQuery,
  ListUsersQuery,
} from './admin.schemas.js';

/** Visao administrativa do usuario: inclui status, mas nunca o hash da senha. */
function toAdminUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    lockedUntil: user.lockedUntil,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  async listOrders(query: ListAdminOrdersQuery) {
    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
    };
    const [orders, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: { items: true, user: { select: { id: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return paginate(
      orders.map((o) => ({ ...toOrderResponse(o), customer: o.user })),
      total,
      query.page,
      query.limit,
    );
  }

  async listUsers(query: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { email: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return paginate(users.map(toAdminUser), total, query.page, query.limit);
  }

  async changeUserStatus(
    targetId: string,
    input: ChangeUserStatusInput,
    actorId: string,
    ip: string,
  ) {
    if (targetId === actorId) {
      throw new ConflictException('Voce nao pode alterar o proprio status');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!target) throw new NotFoundException('Usuario nao encontrado');
    // Um MASTER comprometido nao consegue derrubar os outros MASTERs pela API
    if (target.role === 'MASTER') {
      throw new ForbiddenException('Nao e permitido alterar outro MASTER');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetId },
      data:
        input.status === 'BLOCKED'
          ? { status: 'BLOCKED' }
          : { status: 'ACTIVE', failedLoginAttempts: 0, lockedUntil: null },
    });
    if (input.status === 'BLOCKED') {
      // Revoga os refresh tokens: o usuario perde o acesso quando o access token
      // atual expirar (no maximo JWT_ACCESS_TTL_SECONDS).
      await this.tokens.revokeAllForUser(targetId);
    }

    await this.audit.log({
      action:
        input.status === 'BLOCKED'
          ? 'admin.user_blocked'
          : 'admin.user_unblocked',
      actorId,
      targetType: 'user',
      targetId,
      ip,
    });
    return toAdminUser(updated);
  }

  async listAuditLogs(query: ListAuditLogsQuery) {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
    };
    const [logs, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paginate(
      logs.map((log) => ({
        ...log,
        metadata: JSON.parse(log.metadata) as unknown,
      })),
      total,
      query.page,
      query.limit,
    );
  }
}
