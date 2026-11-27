import { z } from 'zod';

/** S14 - paginacao obrigatoria com teto: ninguem baixa a tabela inteira numa requisicao. */
export const MAX_PAGE_SIZE = 50;

export const paginationSchema = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
};

export function paginate<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
) {
  return {
    data,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}
