import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { paginate } from '../common/pagination.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toAdminProduct, toPublicProduct } from './product.mapper.js';
import type {
  CreateProductInput,
  ListProductsQuery,
  UpdateProductInput,
} from './products.schemas.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListProductsQuery, options: { admin: boolean }) {
    // S11 - filtros montados como objeto do Prisma (parametrizado), nunca SQL concatenado
    const where: Prisma.ProductWhereInput = {
      ...(options.admin ? {} : { active: true }),
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? { priceCents: { gte: query.minPrice, lte: query.maxPrice } }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: { [query.sort]: query.order },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    const mapper = options.admin ? toAdminProduct : toPublicProduct;
    return paginate(items.map(mapper), total, query.page, query.limit);
  }

  async findPublic(id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, active: true },
    });
    // Produto inativo responde igual a inexistente: nao revela o que esta oculto
    if (!product) throw new NotFoundException('Produto nao encontrado');
    return toPublicProduct(product);
  }

  async create(input: CreateProductInput, actorId: string, ip: string) {
    const product = await this.prisma.product.create({ data: input });
    await this.audit.log({
      action: 'product.created',
      actorId,
      targetType: 'product',
      targetId: product.id,
      metadata: { priceCents: product.priceCents, stock: product.stock },
      ip,
    });
    return toAdminProduct(product);
  }

  async update(
    id: string,
    input: UpdateProductInput,
    actorId: string,
    ip: string,
  ) {
    const before = await this.prisma.product.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Produto nao encontrado');

    const product = await this.prisma.product.update({
      where: { id },
      data: input,
    });
    await this.audit.log({
      action: 'product.updated',
      actorId,
      targetType: 'product',
      targetId: id,
      metadata: {
        fields: Object.keys(input).join(','),
        ...(input.priceCents !== undefined
          ? { priceFrom: before.priceCents, priceTo: product.priceCents }
          : {}),
      },
      ip,
    });
    return toAdminProduct(product);
  }

  /** Soft delete: pedidos antigos continuam referenciando o produto. */
  async deactivate(id: string, actorId: string, ip: string) {
    const { count } = await this.prisma.product.updateMany({
      where: { id },
      data: { active: false },
    });
    if (count === 0) throw new NotFoundException('Produto nao encontrado');
    await this.audit.log({
      action: 'product.deactivated',
      actorId,
      targetType: 'product',
      targetId: id,
      ip,
    });
  }
}
