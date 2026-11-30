import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { paginate } from '../common/pagination.js';
import { Prisma } from '../generated/prisma/client.js';
import type { OrderStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toOrderResponse } from './order.mapper.js';
import { canTransition } from './order-status.js';
import {
  type CreateOrderInput,
  type ListOrdersQuery,
  ORDER_LIMITS,
} from './orders.schemas.js';

type Tx = Prisma.TransactionClient;

export interface CreateOrderResult {
  order: ReturnType<typeof toOrderResponse>;
  replayed: boolean;
}

class OutOfStockError extends ConflictException {
  constructor(productId: string) {
    super({ message: 'Estoque insuficiente', errors: [{ field: productId }] });
  }
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    userId: string,
    idempotencyKey: string,
    input: CreateOrderInput,
    ip: string,
  ): Promise<CreateOrderResult> {
    const requestHash = hashRequest(input);

    // S26 - mesma chave ja usada? devolve o mesmo pedido, sem criar outro
    const replay = await this.findReplay(userId, idempotencyKey, requestHash);
    if (replay) return replay;

    try {
      const order = await this.prisma.$transaction(async (tx) => {
        await this.assertPendingLimit(tx, userId);

        // Registrar a chave DENTRO da transacao: se o pedido falhar (sem estoque),
        // a chave e desfeita junto e o cliente pode tentar de novo com ela.
        const key = await tx.idempotencyKey.create({
          data: { userId, key: idempotencyKey, requestHash },
        });

        const lines = [];
        for (const item of input.items) {
          lines.push(await this.reserveItem(tx, item.productId, item.quantity));
        }

        // S15 - total calculado no servidor a partir dos precos do banco
        const totalCents = lines.reduce(
          (sum, line) => sum + line.unitPriceCents * line.quantity,
          0,
        );

        const created = await tx.order.create({
          data: {
            userId,
            totalCents,
            expiresAt: new Date(
              Date.now() + ORDER_LIMITS.pendingTtlMinutes * 60_000,
            ),
            items: { create: lines },
          },
          include: { items: true },
        });

        await tx.idempotencyKey.update({
          where: { id: key.id },
          data: { orderId: created.id },
        });
        return created;
      });

      await this.audit.log({
        action: 'order.created',
        actorId: userId,
        targetType: 'order',
        targetId: order.id,
        metadata: { totalCents: order.totalCents, items: order.items.length },
        ip,
      });
      return { order: toOrderResponse(order), replayed: false };
    } catch (error) {
      // Duas requisicoes simultaneas com a mesma chave: a segunda cai aqui
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const concurrent = await this.findReplay(
          userId,
          idempotencyKey,
          requestHash,
        );
        if (concurrent) return concurrent;
        throw new ConflictException('Pedido com esta chave em processamento');
      }
      throw error;
    }
  }

  /**
   * S17 - limite de pedidos pendentes (evita "segurar" estoque sem pagar).
   *
   * Contar FORA da transacao deixa uma janela: 5 pedidos simultaneos do mesmo
   * cliente contariam 2 pendentes e todos passariam. O SELECT ... FOR UPDATE
   * trava a linha do usuario ate o fim da transacao, entao pedidos do MESMO
   * cliente entram em fila; clientes diferentes seguem em paralelo.
   * Query parametrizada (tagged template), nunca $queryRawUnsafe (S11).
   */
  private async assertPendingLimit(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const pending = await tx.order.count({
      where: { userId, status: 'PENDING' },
    });
    if (pending >= ORDER_LIMITS.maxPendingOrders) {
      throw new ConflictException(
        `Limite de ${ORDER_LIMITS.maxPendingOrders} pedidos pendentes atingido. Pague ou cancele um pedido.`,
      );
    }
  }

  /**
   * S16 - Reserva ATOMICA de estoque.
   * O "WHERE stock >= quantidade" e o decremento acontecem num unico UPDATE:
   * nao existe janela entre verificar e gravar (sem TOCTOU).
   * Se nenhuma linha for afetada, nao havia estoque -> erro -> rollback de tudo.
   */
  private async reserveItem(tx: Tx, productId: string, quantity: number) {
    const { count } = await tx.product.updateMany({
      where: { id: productId, active: true, stock: { gte: quantity } },
      data: { stock: { decrement: quantity } },
    });
    if (count !== 1) throw new OutOfStockError(productId);

    const product = await tx.product.findUniqueOrThrow({
      where: { id: productId },
    });
    return {
      productId,
      productName: product.name,
      unitPriceCents: product.priceCents,
      quantity,
    };
  }

  private async findReplay(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<CreateOrderResult | null> {
    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
      include: { order: { include: { items: true } } },
    });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      // Mesma chave com outro conteudo: erro do cliente ou tentativa de abuso
      throw new UnprocessableEntityException(
        'Idempotency-Key ja usada com outro conteudo',
      );
    }
    if (!existing.order) {
      throw new ConflictException('Pedido com esta chave em processamento');
    }
    return { order: toOrderResponse(existing.order), replayed: true };
  }

  async listForUser(userId: string, query: ListOrdersQuery) {
    const where = { userId };
    const [orders, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return paginate(
      orders.map(toOrderResponse),
      total,
      query.page,
      query.limit,
    );
  }

  /**
   * S07 / API1 (BOLA) - o filtro por userId fica NA QUERY.
   * Pedido de outro usuario responde 404 (e nao 403) para nem confirmar que ele existe.
   */
  async findForUser(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Pedido nao encontrado');
    return toOrderResponse(order);
  }

  /** Pagamento SIMULADO: so o dono, so pedido pendente e nao expirado. */
  async pay(userId: string, orderId: string, ip: string) {
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        userId,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      data: { status: 'PAID' },
    });
    if (count !== 1) {
      await this.findForUser(userId, orderId); // 404 se nao for dele
      throw new ConflictException('Pedido nao pode ser pago');
    }
    await this.audit.log({
      action: 'order.paid',
      actorId: userId,
      targetType: 'order',
      targetId: orderId,
      ip,
    });
    return this.findForUser(userId, orderId);
  }

  async cancelForUser(userId: string, orderId: string, ip: string) {
    await this.findForUser(userId, orderId);
    const canceled = await this.cancelAndRestock(orderId, ['PENDING']);
    if (!canceled) throw new ConflictException('Pedido nao pode ser cancelado');
    await this.audit.log({
      action: 'order.canceled',
      actorId: userId,
      targetType: 'order',
      targetId: orderId,
      ip,
    });
    return this.findForUser(userId, orderId);
  }

  /**
   * Cancela e devolve o estoque numa transacao.
   * O updateMany com filtro de status garante que o estoque so volta UMA vez,
   * mesmo se o job de expiracao e o cliente cancelarem ao mesmo tempo.
   */
  async cancelAndRestock(
    orderId: string,
    fromStatuses: OrderStatus[],
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: { in: fromStatuses } },
        data: { status: 'CANCELED' },
      });
      if (count !== 1) return false;

      const items = await tx.orderItem.findMany({ where: { orderId } });
      for (const item of items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }
      return true;
    });
  }

  /** S17 - libera o estoque de pedidos pendentes vencidos. */
  async expirePendingOrders(now = new Date()): Promise<number> {
    const expired = await this.prisma.order.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now } },
      select: { id: true },
      take: 100,
    });
    let total = 0;
    for (const { id } of expired) {
      if (await this.cancelAndRestock(id, ['PENDING'])) {
        total++;
        await this.audit.log({
          action: 'order.expired',
          targetType: 'order',
          targetId: id,
        });
      }
    }
    return total;
  }

  /** Usado pelo admin: valida a transicao pela maquina de estados. */
  async changeStatus(
    orderId: string,
    to: OrderStatus,
    actorId: string,
    ip: string,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Pedido nao encontrado');
    if (!canTransition(order.status, to)) {
      throw new ConflictException(
        `Transicao invalida: ${order.status} -> ${to}`,
      );
    }

    const ok =
      to === 'CANCELED'
        ? await this.cancelAndRestock(orderId, [order.status])
        : (
            await this.prisma.order.updateMany({
              where: { id: orderId, status: order.status },
              data: { status: to },
            })
          ).count === 1;
    if (!ok) throw new ConflictException('Pedido alterado por outra operacao');

    await this.audit.log({
      action: 'order.status_changed',
      actorId,
      targetType: 'order',
      targetId: orderId,
      metadata: { from: order.status, to },
      ip,
    });
    const updated = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: true },
    });
    return toOrderResponse(updated);
  }
}

/** Hash canonico do corpo: a ordem dos itens nao muda o resultado. */
function hashRequest(input: CreateOrderInput): string {
  const canonical = [...input.items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((i) => `${i.productId}:${i.quantity}`)
    .join('|');
  return createHash('sha256').update(canonical).digest('hex');
}
