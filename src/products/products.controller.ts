import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { ClientIp, CurrentUser, Public } from '../auth/decorators.js';
import { Roles } from '../auth/roles.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  type CreateProductInput,
  createProductSchema,
  type ListProductsQuery,
  listProductsSchema,
  type UpdateProductInput,
  updateProductSchema,
} from './products.schemas.js';
import { ProductsService } from './products.service.js';

/** IDs invalidos sao barrados antes de chegar no banco (S08/S09). */
const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Public()
  @Get()
  list(
    @Query(new ZodValidationPipe(listProductsSchema)) query: ListProductsQuery,
  ) {
    return this.products.list(query, { admin: false });
  }

  @Public()
  @Get(':id')
  findOne(@Param('id', uuid) id: string) {
    return this.products.findPublic(id);
  }

  @Roles('MASTER')
  @Post()
  create(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.products.create(body, user.sub, ip);
  }

  @Roles('MASTER')
  @Patch(':id')
  update(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    return this.products.update(id, body, user.sub, ip);
  }

  @Roles('MASTER')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    await this.products.deactivate(id, user.sub, ip);
  }
}

/** Visao do MASTER: inclui produtos inativos e estoque exato. */
@Roles('MASTER')
@Controller('admin/products')
export class AdminProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listProductsSchema)) query: ListProductsQuery,
  ) {
    return this.products.list(query, { admin: true });
  }
}
