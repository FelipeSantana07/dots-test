import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';

export const listAdminOrdersSchema = z.strictObject({
  ...paginationSchema,
  status: z
    .enum(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELED'])
    .optional(),
  userId: z.uuid().optional(),
});
export type ListAdminOrdersQuery = z.infer<typeof listAdminOrdersSchema>;

export const changeOrderStatusSchema = z.strictObject({
  // PENDING nao aparece: nenhum pedido pode "voltar" a ficar pendente
  status: z.enum(['PAID', 'SHIPPED', 'DELIVERED', 'CANCELED']),
});
export type ChangeOrderStatusInput = z.infer<typeof changeOrderStatusSchema>;

export const listUsersSchema = z.strictObject({
  ...paginationSchema,
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersSchema>;

export const changeUserStatusSchema = z.strictObject({
  status: z.enum(['ACTIVE', 'BLOCKED']),
});
export type ChangeUserStatusInput = z.infer<typeof changeUserStatusSchema>;

export const listAuditLogsSchema = z.strictObject({
  ...paginationSchema,
  action: z
    .string()
    .regex(/^[a-z_.]{1,64}$/)
    .optional(),
  actorId: z.uuid().optional(),
});
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsSchema>;
