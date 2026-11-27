import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { toPlainText } from '../common/security/sanitize.js';

/** Precos em centavos. Teto evita valores absurdos/overflow em somas. */
export const MAX_PRICE_CENTS = 10_000_000; // R$ 100.000,00
export const MAX_STOCK = 100_000;

const name = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .transform(toPlainText)
  .pipe(z.string().min(2, 'nome invalido'));

const description = z.string().max(2000).transform(toPlainText);
const priceCents = z.number().int().min(0).max(MAX_PRICE_CENTS);
const stock = z.number().int().min(0).max(MAX_STOCK);

export const createProductSchema = z.strictObject({
  name,
  description: description.default(''),
  priceCents,
  stock: stock.default(0),
  active: z.boolean().default(true),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    priceCents: priceCents.optional(),
    stock: stock.optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'informe ao menos um campo',
  });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

/**
 * Query string: tudo validado, inclusive ordenacao por lista branca.
 * Aceitar "sort" livre permitiria ordenar/inferir por campos internos.
 */
export const listProductsSchema = z
  .strictObject({
    ...paginationSchema,
    search: z.string().trim().min(1).max(100).optional(),
    minPrice: z.coerce.number().int().min(0).max(MAX_PRICE_CENTS).optional(),
    maxPrice: z.coerce.number().int().min(0).max(MAX_PRICE_CENTS).optional(),
    sort: z.enum(['name', 'priceCents', 'createdAt']).default('createdAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    { message: 'minPrice deve ser menor ou igual a maxPrice' },
  );
export type ListProductsQuery = z.infer<typeof listProductsSchema>;
