import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  checkPasswordPolicy,
  getDummyHash,
  hashPassword,
  verifyPassword,
} from '../common/security/password.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toPublicUser } from '../users/user.mapper.js';
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UpdateMeInput,
} from './auth.schemas.js';
import type { TokenPair } from './auth.types.js';
import { TokenService } from './token.service.js';

/** S03 - bloqueio progressivo */
export const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCK_MINUTES = 15;
const MAX_LOCK_MINUTES = 24 * 60;

const INVALID_CREDENTIALS = 'Credenciais invalidas';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  /**
   * S04 - A resposta e IDENTICA se o e-mail ja existir ou nao.
   * Assim o cadastro nao pode ser usado para descobrir quem e cliente da loja.
   * (Num sistema real, o dono do e-mail recebe um aviso por e-mail.)
   */
  async register(input: RegisterInput, ip: string) {
    const problems = checkPasswordPolicy(input.password, input.email);
    if (problems.length > 0) {
      throw new BadRequestException({
        message: 'Senha nao atende a politica',
        errors: problems.map((message) => ({ field: 'password', message })),
      });
    }

    const passwordHash = await hashPassword(input.password);
    try {
      const user = await this.prisma.user.create({
        data: { name: input.name, email: input.email, passwordHash },
      });
      await this.audit.log({
        action: 'auth.register',
        actorId: user.id,
        targetType: 'user',
        targetId: user.id,
        ip,
      });
    } catch (error) {
      const duplicated =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002';
      if (!duplicated) throw error;
      await this.audit.log({ action: 'auth.register_duplicate', ip });
    }

    return {
      message: 'Cadastro recebido. Se os dados forem validos, faca login.',
    };
  }

  async login(input: LoginInput, ip: string): Promise<TokenPair> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    // Sempre executa a verificacao do argon2 (com hash falso se o usuario nao existe)
    // para o tempo de resposta nao denunciar se o e-mail esta cadastrado (S04).
    const passwordOk = await verifyPassword(
      user?.passwordHash ?? (await getDummyHash()),
      input.password,
    );

    if (!user) {
      await this.audit.log({ action: 'auth.login_failed', ip });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const locked = user.lockedUntil !== null && user.lockedUntil > new Date();
    if (locked || user.status !== 'ACTIVE') {
      await this.audit.log({
        action: locked ? 'auth.login_locked' : 'auth.login_blocked_user',
        actorId: user.id,
        ip,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (!passwordOk) {
      await this.registerFailure(user.id, ip);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
    await this.audit.log({ action: 'auth.login', actorId: user.id, ip });
    return this.tokens.issue(user);
  }

  refresh(refreshToken: string, ip: string): Promise<TokenPair> {
    return this.tokens.rotate(refreshToken, ip);
  }

  async logout(refreshToken: string, userId: string, ip: string) {
    await this.tokens.revoke(refreshToken, userId);
    await this.audit.log({ action: 'auth.logout', actorId: userId, ip });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario nao encontrado');
    return toPublicUser(user);
  }

  async updateMe(userId: string, input: UpdateMeInput) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { name: input.name },
    });
    return toPublicUser(user);
  }

  async changePassword(userId: string, input: ChangePasswordInput, ip: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario nao encontrado');

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new UnauthorizedException('Senha atual incorreta');
    }
    const problems = checkPasswordPolicy(input.newPassword, user.email);
    if (problems.length > 0) {
      throw new BadRequestException({
        message: 'Senha nao atende a politica',
        errors: problems.map((message) => ({ field: 'newPassword', message })),
      });
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    // Trocar a senha derruba todas as sessoes (caso a conta estivesse comprometida)
    await this.tokens.revokeAllForUser(userId);
    await this.audit.log({
      action: 'auth.password_changed',
      actorId: userId,
      ip,
    });
  }

  /**
   * O contador e incrementado PELO BANCO (UPDATE ... SET x = x + 1).
   * Ler o valor e gravar "valor + 1" na aplicacao perderia incrementos com
   * tentativas simultaneas: 5 senhas erradas em paralelo leriam 0 e gravariam 1,
   * e o bloqueio nunca dispararia (race condition exploravel em brute force).
   */
  private async registerFailure(userId: string, ip: string) {
    const { failedLoginAttempts: attempts } = await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginAttempts: { increment: 1 } },
      select: { failedLoginAttempts: true },
    });

    let lockedUntil: Date | null = null;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      // 15 min, 30 min, 60 min... ate 24h
      const exponent = attempts - MAX_FAILED_ATTEMPTS;
      const minutes = Math.min(
        BASE_LOCK_MINUTES * 2 ** exponent,
        MAX_LOCK_MINUTES,
      );
      lockedUntil = new Date(Date.now() + minutes * 60_000);
      await this.prisma.user.update({
        where: { id: userId },
        data: { lockedUntil },
      });
    }
    await this.audit.log({
      action: lockedUntil ? 'auth.account_locked' : 'auth.login_failed',
      actorId: userId,
      metadata: { attempts },
      ip,
    });
  }
}
