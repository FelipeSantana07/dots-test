import { randomUUID } from 'node:crypto';
import helmet from '@fastify/helmet';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Env } from './config/env.js';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';

/** S13 - tamanho maximo do body. Acima disso: 413, antes de fazer parse. */
export const BODY_LIMIT_BYTES = 100 * 1024;

/**
 * Cria o adapter Fastify com as configuracoes de seguranca.
 * Usado tanto no main.ts quanto nos testes e2e, para que os testes
 * validem exatamente o mesmo hardening da aplicacao real.
 */
export function createFastifyAdapter(env: Env): FastifyAdapter {
  return new FastifyAdapter({
    bodyLimit: BODY_LIMIT_BYTES,
    trustProxy: env.TRUST_PROXY,
    // Sempre gera o id no servidor (nao confia em header vindo do cliente).
    genReqId: () => randomUUID(),
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            // Nunca logar credenciais (S22)
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.headers["idempotency-key"]',
              ],
              censor: '[REDACTED]',
            },
          },
  });
}

export async function configureApp(
  app: NestFastifyApplication,
  env: Env,
): Promise<void> {
  // S19 - headers de seguranca. A API so devolve JSON, entao a CSP e a mais restrita possivel.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    hsts: env.NODE_ENV === 'production',
  });

  // S19 - CORS com allowlist explicita. Nada de origin: '*'.
  // Apps mobile nao enviam Origin, entao nao sao afetados pelo CORS.
  app.enableCors({
    origin: env.CORS_ORIGINS,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Idempotent-Replayed'],
    credentials: false,
    maxAge: 600,
  });

  // Devolve o requestId para o cliente poder citar em suporte/log
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onSend', async (request, reply) => {
    void reply.header('X-Request-Id', request.id);
    void reply.header('Cache-Control', 'no-store');
  });

  app.useGlobalFilters(new AllExceptionsFilter());
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.enableShutdownHooks();

  // S23 - documentacao interativa SOMENTE fora de producao.
  // Em producao, expor o mapa completo da API facilita o reconhecimento do atacante.
  if (env.NODE_ENV === 'development') {
    setupOpenApi(app);
  }
}

function setupOpenApi(app: NestFastifyApplication) {
  // A Swagger UI precisa carregar scripts/estilos proprios: CSP relaxada SO em /docs.
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/docs')) {
      void reply.header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
      );
    }
  });

  const config = new DocumentBuilder()
    .setTitle('Dots Store API')
    .setDescription(
      'API de estudo de seguranca (OWASP API Top 10). Rotas protegidas usam Bearer token.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addSecurityRequirements('bearer')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs/openapi.json',
  });
}
