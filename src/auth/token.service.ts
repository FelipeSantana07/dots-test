import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuditService } from '../audit/audit.service.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AccessTokenPayload, TokenPair } from './auth.types.js';

/**
 * S02 - Ciclo de vida dos tokens.
 *
 * Access token: JWT curto, stateless.
 * Refresh token: valor aleatorio opaco (256 bits). No banco fica so o SHA-256 dele,
 * entao um vazamento do banco nao entrega tokens validos.
 *
 * Rotacao: cada refresh invalida o token usado e emite um novo da mesma "familia".
 * Deteccao de reuso: se um token JA USADO aparecer de novo, alguem o roubou;
 * a familia inteira e revogada e o usuario precisa logar de novo.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async issue(
    user: { id: string; role: Role },
    familyId: string = randomUUID(),
  ): Promise<TokenPair> {
    const payload: AccessTokenPayload = { sub: user.id, role: user.role };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      issuer: this.env.JWT_ISSUER,
      audience: this.env.JWT_AUDIENCE,
      jwtid: randomUUID(),
    });

    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(
          Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
        ),
      },
    });

    return {
      tokenType: 'Bearer',
      accessToken,
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      refreshToken,
    };
  }

  async rotate(refreshToken: string, ip?: string): Promise<TokenPair> {
    const invalid = new UnauthorizedException('Refresh token invalido');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: { select: { id: true, role: true, status: true } } },
    });
    if (!stored) throw invalid;

    if (stored.replacedAt || stored.revokedAt) {
      await this.revokeFamily(stored.familyId);
      await this.audit.log({
        action: 'auth.refresh_token_reuse',
        actorId: stored.userId,
        targetType: 'token_family',
        targetId: stored.familyId,
        ip,
      });
      throw invalid;
    }

    if (stored.expiresAt <= new Date() || stored.user.status !== 'ACTIVE') {
      throw invalid;
    }

    // Marca como usado de forma atomica: se duas requisicoes usarem o mesmo
    // token ao mesmo tempo, so uma consegue (count === 1). A outra e tratada como reuso.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, replacedAt: null, revokedAt: null },
      data: { replacedAt: new Date() },
    });
    if (count !== 1) {
      await this.revokeFamily(stored.familyId);
      throw invalid;
    }

    return this.issue(stored.user, stored.familyId);
  }

  /** Logout: revoga a familia do token apresentado (a sessao daquele dispositivo). */
  async revoke(refreshToken: string, userId: string): Promise<void> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (stored && stored.userId === userId) {
      await this.revokeFamily(stored.familyId);
    }
  }

  /** Revoga todas as sessoes do usuario (troca de senha, bloqueio). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
