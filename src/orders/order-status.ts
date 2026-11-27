import type { OrderStatus } from '../generated/prisma/enums.js';

/**
 * Maquina de estados do pedido. Qualquer transicao fora desta tabela e recusada,
 * mesmo para o MASTER (ex.: DELIVERED -> PENDING para "reusar" um pedido).
 */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['PAID', 'CANCELED'],
  PAID: ['SHIPPED', 'CANCELED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
