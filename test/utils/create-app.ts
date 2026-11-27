import { Test } from '@nestjs/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../src/app.module.js';
import { configureApp, createFastifyAdapter } from '../../src/app.setup.js';
import { getEnv } from '../../src/config/env.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

/** Sobe a aplicacao com o MESMO hardening do main.ts. */
export async function createTestApp() {
  const env = getEnv();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter(env),
  );
  await configureApp(app, env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return { app, prisma: app.get(PrismaService) };
}
