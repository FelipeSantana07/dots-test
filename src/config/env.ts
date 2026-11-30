import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/**
 * S21 - Validacao das variaveis de ambiente no boot.
 * Se algo estiver faltando ou invalido, a aplicacao NAO sobe (fail fast),
 * evitando rodar em producao com configuracao insegura ou incompleta.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  // So ative atras de um proxy confiavel; do contrario o cliente pode
  // forjar X-Forwarded-For e burlar o rate limit por IP (S13).
  TRUST_PROXY: booleanFromString,
  // Falha cedo se sobrar uma URL antiga do SQLite (file:...) no .env
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'use uma URL postgresql://'),

  // S05 - JWT. O segredo precisa ter entropia suficiente para HS256 (>= 32 bytes).
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'use pelo menos 32 caracteres aleatorios'),
  JWT_ISSUER: z.string().min(1).default('dots-store-api'),
  JWT_AUDIENCE: z.string().min(1).default('dots-store-clients'),
  // Access token curto: se vazar, vale por pouco tempo (S02)
  JWT_ACCESS_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(3600)
    .default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
});

export type Env = z.infer<typeof envSchema>;

/** Carrega o .env (Node >= 22) sem sobrescrever variaveis ja definidas. */
export function loadEnvFile(): void {
  try {
    process.loadEnvFile();
  } catch {
    // sem .env: usa apenas as variaveis do ambiente (ex.: CI, container)
  }
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    // Mostra apenas o NOME da variavel e o problema, nunca o valor (pode ser segredo).
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Variaveis de ambiente invalidas:\n${issues}`);
  }
  return parsed.data;
}

/** Le e valida o ambiente uma unica vez (usado no bootstrap e no ConfigModule). */
let cached: Env | undefined;
export function getEnv(): Env {
  if (!cached) {
    loadEnvFile();
    cached = validateEnv(process.env);
  }
  return cached;
}
