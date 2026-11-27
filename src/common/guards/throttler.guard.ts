import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * S13 - Rate limit.
 * Chave = id do usuario quando autenticado (trocar de IP nao ajuda quem tem conta),
 * senao o IP. O IP so considera X-Forwarded-For se TRUST_PROXY estiver ativo.
 *
 * Obs.: o armazenamento padrao e em memoria (uma instancia). Ao escalar
 * horizontalmente, troque o storage por Redis para o limite ser compartilhado.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req['user'] as { sub?: string } | undefined;
    if (user?.sub) return Promise.resolve(`user:${user.sub}`);
    return Promise.resolve(`ip:${String(req['ip'])}`);
  }
}
