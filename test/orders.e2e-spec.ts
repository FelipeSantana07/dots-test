import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OrdersService } from '../src/orders/orders.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/create-app.js';
import {
  createCustomerWithToken,
  createMasterAndLogin,
  idempotencyKey,
} from './utils/helpers.js';

describe('Pedidos (S07, S15, S16, S17, S26)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  beforeEach(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterEach(async () => {
    await app.close();
  });

  const createProduct = (stock: number, priceCents = 1000) =>
    prisma.product.create({
      data: { name: 'Produto Teste', priceCents, stock },
    });

  const postOrder = (
    token: string,
    items: unknown,
    key: string = idempotencyKey(),
  ) =>
    request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ items });

  it('calcula o preco no servidor e recusa preco enviado pelo cliente (S15)', async () => {
    const product = await createProduct(5, 2500);
    const { accessToken } = await createCustomerWithToken(app, prisma);

    await postOrder(accessToken, [
      { productId: product.id, quantity: 2, unitPriceCents: 1 },
    ]).expect(400);

    const res = await postOrder(accessToken, [
      { productId: product.id, quantity: 2 },
    ]).expect(201);
    expect(res.body.totalCents).toBe(5000);
  });

  it('nao vende mais do que o estoque com compras simultaneas (S16)', async () => {
    const product = await createProduct(1);
    const buyers = await Promise.all(
      Array.from({ length: 10 }, () => createCustomerWithToken(app, prisma)),
    );

    const results = await Promise.all(
      buyers.map((b) =>
        postOrder(b.accessToken, [{ productId: product.id, quantity: 1 }]),
      ),
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(0);
  });

  it('pedido com varios itens e atomico: sem estoque em um, nada e baixado (S16)', async () => {
    const ok = await createProduct(5);
    const empty = await createProduct(0);
    const { accessToken } = await createCustomerWithToken(app, prisma);

    await postOrder(accessToken, [
      { productId: ok.id, quantity: 2 },
      { productId: empty.id, quantity: 1 },
    ]).expect(409);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: ok.id },
    });
    expect(after.stock).toBe(5);
  });

  it('cliente nao ve pedido de outro cliente - BOLA (S07)', async () => {
    const product = await createProduct(5);
    const alice = await createCustomerWithToken(app, prisma);
    const bob = await createCustomerWithToken(app, prisma);

    const order = await postOrder(alice.accessToken, [
      { productId: product.id, quantity: 1 },
    ]).expect(201);

    const server = app.getHttpServer();
    await request(server)
      .get(`/v1/orders/${order.body.id}`)
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(404);
    await request(server)
      .post(`/v1/orders/${order.body.id}/pay`)
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(404);
    await request(server)
      .post(`/v1/orders/${order.body.id}/cancel`)
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(404);

    const bobList = await request(server)
      .get('/v1/orders')
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);
    expect(bobList.body.data).toHaveLength(0);
  });

  it('mesma Idempotency-Key nao cria pedido duplicado (S26)', async () => {
    const product = await createProduct(5);
    const { accessToken, user } = await createCustomerWithToken(app, prisma);
    const key = idempotencyKey();
    const items = [{ productId: product.id, quantity: 1 }];

    const first = await postOrder(accessToken, items, key).expect(201);
    const retry = await postOrder(accessToken, items, key).expect(200);

    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.id).toBe(first.body.id);
    expect(await prisma.order.count({ where: { userId: user.id } })).toBe(1);

    // mesma chave com outro conteudo e rejeitada
    await postOrder(
      accessToken,
      [{ productId: product.id, quantity: 2 }],
      key,
    ).expect(422);
  });

  it('exige Idempotency-Key valida (S26)', async () => {
    const product = await createProduct(5);
    const { accessToken } = await createCustomerWithToken(app, prisma);
    await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ items: [{ productId: product.id, quantity: 1 }] })
      .expect(400);
  });

  it('limita quantidade por item e pedidos pendentes (S17)', async () => {
    const product = await createProduct(100);
    const { accessToken } = await createCustomerWithToken(app, prisma);
    const item = (quantity: number) => [{ productId: product.id, quantity }];

    await postOrder(accessToken, item(11)).expect(400);

    for (let i = 0; i < 3; i++) {
      await postOrder(accessToken, item(1)).expect(201);
    }
    await postOrder(accessToken, item(1)).expect(409);
  });

  it('limite de pendentes vale mesmo com pedidos simultaneos (S17)', async () => {
    const product = await createProduct(100);
    const { user, accessToken } = await createCustomerWithToken(app, prisma);

    // 5 pedidos EM PARALELO do mesmo cliente (cabe na cota de 5 pedidos/minuto)
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        postOrder(accessToken, [{ productId: product.id, quantity: 1 }]),
      ),
    );
    const statuses = results.map((r) => r.status).sort((x, y) => x - y);
    expect(statuses).toEqual([201, 201, 201, 409, 409]);

    const pending = await prisma.order.count({
      where: { userId: user.id, status: 'PENDING' },
    });
    expect(pending).toBe(3);
    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(97);
  });

  it('pedido pendente expirado e cancelado e devolve o estoque (S17)', async () => {
    const product = await createProduct(3);
    const { accessToken } = await createCustomerWithToken(app, prisma);
    const order = await postOrder(accessToken, [
      { productId: product.id, quantity: 2 },
    ]).expect(201);

    const future = new Date(Date.now() + 16 * 60_000);
    await app.get(OrdersService).expirePendingOrders(future);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(3);
    const expired = await prisma.order.findUniqueOrThrow({
      where: { id: order.body.id },
    });
    expect(expired.status).toBe('CANCELED');
  });

  it('cancelar devolve o estoque uma unica vez', async () => {
    const product = await createProduct(3);
    const { accessToken } = await createCustomerWithToken(app, prisma);
    const order = await postOrder(accessToken, [
      { productId: product.id, quantity: 2 },
    ]).expect(201);

    const cancel = () =>
      request(app.getHttpServer())
        .post(`/v1/orders/${order.body.id}/cancel`)
        .set('Authorization', `Bearer ${accessToken}`);
    const [a, b] = await Promise.all([cancel(), cancel()]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(3);
  });

  it('MASTER nao faz pedidos (S06)', async () => {
    const product = await createProduct(3);
    const { accessToken } = await createMasterAndLogin(app, prisma);
    await postOrder(accessToken, [
      { productId: product.id, quantity: 1 },
    ]).expect(403);
  });
});
