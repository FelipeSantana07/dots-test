import type { Product } from '../generated/prisma/client.js';

/**
 * S10 / API3 - o publico ve apenas "inStock", nao a quantidade exata.
 * Estoque exato ajuda concorrentes e bots de scalping a monitorar a loja.
 */
export function toPublicProduct(product: Product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    inStock: product.stock > 0,
  };
}

/** Visao administrativa (MASTER): inclui estoque e status. */
export function toAdminProduct(product: Product) {
  return {
    ...toPublicProduct(product),
    stock: product.stock,
    active: product.active,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
