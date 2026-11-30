import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/create-app.js';
import {
  createCustomerWithToken,
  createMasterAndLogin,
  idempotencyKey,
  registerAndLogin,
  STRONG_PASSWORD,
} from './utils/helpers.js';

describe('Admin e auditoria (F10-F12, S06, S22)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let masterToken: string;

  beforeEach(async () => {
    ({ app, prisma } = await createTestApp());
    masterToken = (await createMasterAndLogin(app, prisma)).accessToken;
  });

  afterEach(async () => {
    await app.close();
  });

  const asMaster = (req: request.Test) =>
    req.set('Authorization', `Bearer ${masterToken}`);

  it('todas as rotas /admin exigem MASTER (S06)', async () => {
    const { accessToken } = await createCustomerWithToken(app, prisma);
    const server = app.getHttpServer();
    for (const path of [
      '/v1/admin/orders',
      '/v1/admin/users',
      '/v1/admin/audit-logs',
    ]) {
      await request(server).get(path).expect(401);
      await request(server)
        .get(path)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(403);
      await asMaster(request(server).get(path)).expect(200);
    }
  });

  it('busca de usuarios por e-mail ignora maiusculas e minusculas', async () => {
    const { user } = await createCustomerWithToken(app, prisma);
    const res = await asMaster(
      request(app.getHttpServer())
        .get('/v1/admin/users')
        .query({ search: user.email.toUpperCase() }),
    ).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(user.id);
  });

  it('respeita a maquina de estados do pedido', async () => {
    const product = await prisma.product.create({
      data: { name: 'Produto', priceCents: 100, stock: 5 },
    });
    const { accessToken } = await createCustomerWithToken(app, prisma);
    const server = app.getHttpServer();
    const order = await request(server)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Idempotency-Key', idempotencyKey())
      .send({ items: [{ productId: product.id, quantity: 1 }] })
      .expect(201);

    const setStatus = (status: string) =>
      asMaster(
        request(server).patch(`/v1/admin/orders/${order.body.id}/status`),
      ).send({ status });

    await setStatus('SHIPPED').expect(409); // PENDING -> SHIPPED nao pode
    await setStatus('PAID').expect(200);
    await setStatus('SHIPPED').expect(200);
    await setStatus('DELIVERED').expect(200);
    await setStatus('CANCELED').expect(409); // entregue nao volta
    await setStatus('PENDING').expect(400); // nem existe como destino
  });

  it('bloquear usuario impede login e revoga refresh tokens', async () => {
    const server = app.getHttpServer();
    const customer = await registerAndLogin(app);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: customer.email },
    });

    const res = await asMaster(
      request(server).patch(`/v1/admin/users/${user.id}/status`),
    )
      .send({ status: 'BLOCKED' })
      .expect(200);
    expect(res.body.passwordHash).toBeUndefined();

    await request(server)
      .post('/v1/auth/refresh')
      .send({ refreshToken: customer.refreshToken })
      .expect(401);
    await request(server)
      .post('/v1/auth/login')
      .send({ email: customer.email, password: STRONG_PASSWORD })
      .expect(401);
  });

  it('MASTER nao altera o proprio status nem o de outro MASTER', async () => {
    const server = app.getHttpServer();
    const me = await asMaster(request(server).get('/v1/me')).expect(200);
    await asMaster(
      request(server).patch(`/v1/admin/users/${me.body.id}/status`),
    )
      .send({ status: 'BLOCKED' })
      .expect(409);

    const other = await createMasterAndLogin(app, prisma);
    const otherUser = await prisma.user.findUniqueOrThrow({
      where: { email: other.email },
    });
    await asMaster(
      request(server).patch(`/v1/admin/users/${otherUser.id}/status`),
    )
      .send({ status: 'BLOCKED' })
      .expect(403);
  });

  it('auditoria registra eventos sem dados sensiveis (S22)', async () => {
    await registerAndLogin(app);
    const res = await asMaster(
      request(app.getHttpServer()).get(
        '/v1/admin/audit-logs?action=auth.login',
      ),
    ).expect(200);

    expect(res.body.data.length).toBeGreaterThan(0);
    const dump = JSON.stringify(res.body);
    expect(dump).not.toContain(STRONG_PASSWORD);
    expect(dump).not.toContain('argon2');
    expect(dump).not.toMatch(/eyJ[\w-]+\.[\w-]+\./); // nenhum JWT
  });
});
