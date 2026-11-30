import { createHmac } from 'node:crypto';
import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hashPassword } from '../src/common/security/password.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/create-app.js';
import {
  registerAndLogin,
  STRONG_PASSWORD,
  uniqueEmail,
} from './utils/helpers.js';

const b64 = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

describe('Autenticacao (S01-S05, S09, S10)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  // App novo por teste: o rate limit (em memoria) recomeca do zero
  beforeEach(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('guarda a senha com argon2id, nunca em texto puro (S01)', async () => {
    const { email } = await registerAndLogin(app);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.passwordHash).not.toContain(STRONG_PASSWORD);
  });

  it('rejeita senha fraca (S01)', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ name: 'Fulano', email: uniqueEmail(), password: '123456' })
      .expect(400);
  });

  it('rejeita campos extras como "role" - mass assignment (S09)', async () => {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        name: 'Hacker',
        email,
        password: STRONG_PASSWORD,
        role: 'MASTER',
      })
      .expect(400);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });

  it('cadastro com e-mail existente tem a mesma resposta (S04)', async () => {
    const email = uniqueEmail();
    const body = { name: 'Fulano', email, password: STRONG_PASSWORD };
    const first = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(body);
    const second = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(body);
    expect(first.status).toBe(202);
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
  });

  it('login com e-mail inexistente ou senha errada tem a mesma mensagem (S04)', async () => {
    const { email } = await registerAndLogin(app);
    const wrongPassword = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email, password: 'Senha-Errada-Mesmo-123' })
      .expect(401);
    const unknownEmail = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: uniqueEmail(), password: 'Senha-Errada-Mesmo-123' })
      .expect(401);
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });

  it('bloqueia a conta apos 5 falhas, mesmo com a senha certa depois (S03)', async () => {
    // Cria direto no banco para nao gastar a cota de 5 logins/minuto do rate limit
    const email = uniqueEmail();
    await prisma.user.create({
      data: {
        email,
        name: 'Alvo',
        passwordHash: await hashPassword(STRONG_PASSWORD),
      },
    });
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email, password: 'Senha-Errada-Mesmo-123' })
        .expect(401);
    }
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    // novo app = rate limit zerado, isolando o teste do bloqueio de conta
    await app.close();
    ({ app, prisma } = await createTestApp());
    await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email, password: STRONG_PASSWORD })
      .expect(401);
  });

  it('conta todas as falhas de login simultaneas, sem perder incrementos (S03)', async () => {
    const email = uniqueEmail();
    await prisma.user.create({
      data: {
        email,
        name: 'Alvo',
        passwordHash: await hashPassword(STRONG_PASSWORD),
      },
    });

    // 5 senhas erradas EM PARALELO (cabe na cota de 5 logins/minuto)
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer())
          .post('/v1/auth/login')
          .send({ email, password: 'Senha-Errada-Mesmo-123' }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.failedLoginAttempts).toBe(5);
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('limita tentativas de login por IP com 429 (S03)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email: uniqueEmail(), password: 'qualquer-coisa-123' });
      statuses.push(res.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });

  it('/me nao expoe hash nem campos internos (S10)', async () => {
    const { accessToken } = await registerAndLogin(app);
    const res = await request(app.getHttpServer())
      .get('/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(Object.keys(res.body).sort()).toEqual(
      ['createdAt', 'email', 'id', 'name', 'role'].sort(),
    );
  });

  it('exige token em rotas protegidas', async () => {
    await request(app.getHttpServer()).get('/v1/me').expect(401);
    await request(app.getHttpServer())
      .get('/v1/me')
      .set('Authorization', 'Bearer token-invalido')
      .expect(401);
  });

  it('rejeita JWT com "alg: none" (S05)', async () => {
    const { accessToken } = await registerAndLogin(app);
    const payload = JSON.parse(
      Buffer.from(accessToken.split('.')[1]!, 'base64url').toString(),
    );
    const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...payload, role: 'MASTER' })}.`;
    await request(app.getHttpServer())
      .get('/v1/me')
      .set('Authorization', `Bearer ${forged}`)
      .expect(401);
  });

  it('rejeita JWT assinado com outro segredo (S05)', async () => {
    const header = b64({ alg: 'HS256', typ: 'JWT' });
    const body = b64({
      sub: 'x',
      role: 'MASTER',
      iss: 'dots-store-api',
      aud: 'dots-store-clients',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    const signature = createHmac('sha256', 'segredo-do-atacante')
      .update(`${header}.${body}`)
      .digest('base64url');
    await request(app.getHttpServer())
      .get('/v1/me')
      .set('Authorization', `Bearer ${header}.${body}.${signature}`)
      .expect(401);
  });

  it('refresh rotaciona o token e detecta reuso (S02)', async () => {
    const server = app.getHttpServer();
    const { refreshToken } = await registerAndLogin(app);

    const rotated = await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    expect(rotated.body.refreshToken).not.toBe(refreshToken);

    // Reusar o token antigo (simulando roubo) e negado...
    await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
    // ...e revoga a familia inteira: o token novo tambem deixa de valer
    await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(401);
  });

  it('guarda apenas o hash do refresh token (S02)', async () => {
    const { refreshToken } = await registerAndLogin(app);
    const found = await prisma.refreshToken.findFirst({
      where: { tokenHash: refreshToken },
    });
    expect(found).toBeNull();
  });

  it('logout revoga o refresh token', async () => {
    const server = app.getHttpServer();
    const { accessToken, refreshToken } = await registerAndLogin(app);
    await request(server)
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(204);
    await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  it('troca de senha derruba as sessoes existentes', async () => {
    const server = app.getHttpServer();
    const { accessToken, refreshToken } = await registerAndLogin(app);
    await request(server)
      .post('/v1/me/password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: STRONG_PASSWORD,
        newPassword: 'Outra-Senha-Bem-Forte-99',
      })
      .expect(204);
    await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  it('recusa body acima do limite com 413 (S13)', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(200_000) }))
      .expect(413);
  });
});
