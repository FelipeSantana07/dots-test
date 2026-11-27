import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

/** S17 - limites de regra de negocio */
export const ORDER_LIMITS = {
  maxQuantityPerItem: 10,
  maxDistinctItems: 20,
  maxPendingOrders: 3,
  pendingTtlMinutes: 15,
  ordersPerMinute: 5,
} as const;

export const createOrderSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(ORDER_LIMITS.maxQuantityPerItem),
      }),
    )
    .min(1)
    .max(ORDER_LIMITS.maxDistinctItems)
    .refine(
      (items) => new Set(items.map((i) => i.productId)).size === items.length,
      { message: 'produto repetido: some as quantidades em um unico item' },
    ),
  // Repare: NAO existe campo de preco. O preco vem sempre do banco (S15).
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/** S26 - formato aceito para a Idempotency-Key (o app deve gerar um UUID por compra) */
export const idempotencyKeySchema = z
  .string({ error: 'header Idempotency-Key obrigatorio' })
  .regex(/^[A-Za-z0-9_-]{16,64}$/, 'Idempotency-Key invalida');

export const listOrdersSchema = z.strictObject({ ...paginationSchema });
export type ListOrdersQuery = z.infer<typeof listOrdersSchema>;
