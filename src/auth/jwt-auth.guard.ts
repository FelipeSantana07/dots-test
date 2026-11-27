import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { FastifyRequest } from 'fastify';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { AccessTokenPayload, AuthUser } from './auth.types.js';
import { IS_PUBLIC_KEY } from './decorators.js';

/**
 * S05 - Validacao do access token.
 * - algoritmo FIXO (HS256): impede ataques "alg: none" e troca de algoritmo
 * - confere assinatura, exp, iss e aud
 * - aceita somente "Authorization: Bearer <token>"
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<FastifyRequest & { user?: AuthUser }>();
    const token = this.extractBearer(request.headers.authorization);
    if (!token) throw new UnauthorizedException('Nao autenticado');

    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.env.JWT_ACCESS_SECRET,
        algorithms: ['HS256'],
        issuer: this.env.JWT_ISSUER,
        audience: this.env.JWT_AUDIENCE,
      });
      request.user = { sub: payload.sub, role: payload.role };
      return true;
    } catch {
      // Mesma mensagem para token expirado, invalido ou adulterado
      throw new UnauthorizedException('Nao autenticado');
    }
  }

  private extractBearer(header: string | undefined): string | undefined {
    if (!header) return undefined;
    const [scheme, token, ...rest] = header.split(' ');
    if (scheme !== 'Bearer' || !token || rest.length > 0) return undefined;
    return token;
  }
}
