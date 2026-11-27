import request from 'supertest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestApp } from './utils/create-app.js';

describe('Hardening base (S13, S19, S20)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('envia headers de seguranca e requestId (S19)', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('libera CORS apenas para origens da allowlist (S19)', async () => {
    const allowed = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://allowed.test');
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'http://allowed.test',
    );

    const blocked = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://evil.test');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('erros seguem formato padrao, sem stack trace (S20)', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/nao-existe')
      .expect(404);

    expect(res.body).toMatchObject({
      statusCode: 404,
      requestId: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain('at ');
  });

  it('nao expoe a documentacao OpenAPI fora de development (S23)', async () => {
    await request(app.getHttpServer()).get('/docs').expect(404);
    await request(app.getHttpServer()).get('/docs/openapi.json').expect(404);
  });

  it('bloqueia com 429 apos exceder o rate limit (S13)', async () => {
    const server = app.getHttpServer();
    let last = 0;
    for (let i = 0; i < 101; i++) {
      last = (await request(server).get('/health')).status;
    }
    expect(last).toBe(429);
  });
});
