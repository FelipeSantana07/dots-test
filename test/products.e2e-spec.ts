import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/create-app.js';
import { createMasterAndLogin, registerAndLogin } from './utils/helpers.js';

describe('Produtos e RBAC (S06, S09, S10, S12, S14)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let masterToken: string;
  let customerToken: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    masterToken = (await createMasterAndLogin(app, prisma)).accessToken;
    customerToken = (await registerAndLogin(app)).accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  const newProduct = {
    name: 'Teclado Mecanico',
    description: 'ABNT2, switches marrons',
    priceCents: 34990,
    stock: 10,
  };

  it('visitante e cliente nao podem criar produto (S06)', async () => {
    const server = app.getHttpServer();
    await request(server).post('/v1/products').send(newProduct).expect(401);
    await request(server)
      .post('/v1/products')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(newProduct)
      .expect(403);
  });

  it('cliente nao acessa a listagem administrativa (S06)', async () => {
    await request(app.getHttpServer())
      .get('/v1/admin/products')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);
  });

  it('MASTER cria produto e o catalogo publico nao mostra estoque exato (S10)', async () => {
    const server = app.getHttpServer();
    const created = await request(server)
      .post('/v1/products')
      .set('Authorization', `Bearer ${masterToken}`)
      .send(newProduct)
      .expect(201);
    expect(created.body.stock).toBe(10);

    const pub = await request(server)
      .get(`/v1/products/${created.body.id}`)
      .expect(200);
    expect(pub.body.inStock).toBe(true);
    expect(pub.body.stock).toBeUndefined();
  });

  it('busca por nome ignora maiusculas e minusculas', async () => {
    const server = app.getHttpServer();
    const tag = randomUUID().slice(0, 8);
    await request(server)
      .post('/v1/products')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({ ...newProduct, name: `Mouse Gamer ${tag}` })
      .expect(201);

    const res = await request(server)
      .get('/v1/products')
      .query({ search: `mouse gamer ${tag.toUpperCase()}` })
      .expect(200);
    expect(res.body.data).toHaveLength(1);
  });

  it('remove HTML da descricao - XSS armazenado (S12)', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/products')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({
        ...newProduct,
        name: 'Mouse <b>Gamer</b>',
        description:
          'Otimo<script>alert(document.cookie)</script><img src=x onerror=alert(1)>!',
      })
      .expect(201);
    expect(res.body.name).toBe('Mouse Gamer');
    expect(res.body.description).toBe('Otimo!');
  });

  it('rejeita preco negativo, decimal ou campo desconhecido (S09)', async () => {
    const server = app.getHttpServer();
    const auth = { Authorization: `Bearer ${masterToken}` };
    for (const body of [
      { ...newProduct, priceCents: -1 },
      { ...newProduct, priceCents: 10.5 },
      { ...newProduct, id: 'meu-id' },
    ]) {
      await request(server)
        .post('/v1/products')
        .set(auth)
        .send(body)
        .expect(400);
    }
  });

  it('limita o tamanho da pagina (S14)', async () => {
    const server = app.getHttpServer();
    await request(server).get('/v1/products?limit=1000').expect(400);
    const ok = await request(server).get('/v1/products?limit=50').expect(200);
    expect(ok.body.meta.limit).toBe(50);
  });

  it('so aceita ordenacao por campos da lista branca', async () => {
    await request(app.getHttpServer())
      .get('/v1/products?sort=stock')
      .expect(400);
  });

  it('produto desativado some do catalogo publico', async () => {
    const server = app.getHttpServer();
    const auth = { Authorization: `Bearer ${masterToken}` };
    const created = await request(server)
      .post('/v1/products')
      .set(auth)
      .send(newProduct)
      .expect(201);
    await request(server)
      .delete(`/v1/products/${created.body.id}`)
      .set(auth)
      .expect(204);
    await request(server).get(`/v1/products/${created.body.id}`).expect(404);
  });

  it('id invalido retorna 400 sem consultar o banco', async () => {
    await request(app.getHttpServer())
      .get("/v1/products/1' OR '1'='1")
      .expect(400);
  });
});
