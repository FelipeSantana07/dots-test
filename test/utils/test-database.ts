/**
 * URL do banco de testes. Vem de TEST_DATABASE_URL (variavel de ambiente ou .env).
 *
 * Trava de seguranca: a suite e2e APAGA o banco antes de rodar. Por isso so
 * aceitamos um banco cujo nome termine em "_test" -- assim um .env mal
 * configurado nunca aponta os testes para o banco de desenvolvimento ou producao.
 */
export function resolveTestDatabaseUrl(): string {
  try {
    process.loadEnvFile();
  } catch {
    // sem .env: vale o que estiver no ambiente (ex.: CI)
  }

  const raw = process.env['TEST_DATABASE_URL'];
  if (!raw) {
    throw new Error(
      'Defina TEST_DATABASE_URL (ex.: postgresql://usuario:senha@localhost:5432/dots_test)',
    );
  }

  let databaseName: string;
  try {
    databaseName = new URL(raw).pathname.replace(/^\//, '');
  } catch {
    throw new Error('TEST_DATABASE_URL invalida');
  }
  if (!databaseName.endsWith('_test')) {
    throw new Error(
      `TEST_DATABASE_URL precisa apontar para um banco terminado em "_test" (recebido: "${databaseName}")`,
    );
  }
  return raw;
}
