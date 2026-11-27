import { z } from 'zod';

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
  DATABASE_URL: z.string().min(1),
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
