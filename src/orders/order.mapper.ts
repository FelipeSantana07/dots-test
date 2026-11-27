import type { Order, OrderItem } from '../generated/prisma/client.js';

export type OrderWithItems = Order & { items: OrderItem[] };

/** S10 - DTO de saida do pedido */
export function toOrderResponse(order: OrderWithItems) {
  return {
    id: order.id,
    status: order.status,
    totalCents: order.totalCents,
    expiresAt: order.status === 'PENDING' ? order.expiresAt : null,
    createdAt: order.createdAt,
    items: order.items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
      subtotalCents: item.unitPriceCents * item.quantity,
    })),
  };
}
