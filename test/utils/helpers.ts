import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hashPassword } from '../../src/common/security/password.js';
import type { PrismaService } from '../../src/prisma/prisma.service.js';

export const STRONG_PASSWORD = 'Correct-Horse-Battery-42';

export function uniqueEmail(prefix = 'user') {
  return `${prefix}-${randomUUID().slice(0, 8)}@test.local`;
}

export async function registerAndLogin(
  app: NestFastifyApplication,
  email = uniqueEmail(),
) {
  const server = app.getHttpServer();
  await request(server)
    .post('/v1/auth/register')
    .send({ name: 'Cliente Teste', email, password: STRONG_PASSWORD })
    .expect(202);
  const res = await request(server)
    .post('/v1/auth/login')
    .send({ email, password: STRONG_PASSWORD })
    .expect(200);
  return {
    email,
    accessToken: res.body.accessToken as string,
    refreshToken: res.body.refreshToken as string,
  };
}

/** MASTER so existe via seed; nos testes criamos direto no banco. */
export async function createMasterAndLogin(
  app: NestFastifyApplication,
  prisma: PrismaService,
) {
  const email = uniqueEmail('master');
  await prisma.user.create({
    data: {
      email,
      name: 'Master',
      role: 'MASTER',
      passwordHash: await hashPassword(STRONG_PASSWORD),
    },
  });
  const res = await request(app.getHttpServer())
    .post('/v1/auth/login')
    .send({ email, password: STRONG_PASSWORD })
    .expect(200);
  return { email, accessToken: res.body.accessToken as string };
}
