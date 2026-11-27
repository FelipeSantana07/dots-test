import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AuthUser } from './auth.types.js';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Por padrao TODA rota exige autenticacao (secure by default).
 * @Public() libera explicitamente, deixando a excecao visivel no codigo.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx
      .switchToHttp()
      .getRequest<FastifyRequest & { user: AuthUser }>();
    return request.user;
  },
);

export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string =>
    ctx.switchToHttp().getRequest<FastifyRequest>().ip,
);
