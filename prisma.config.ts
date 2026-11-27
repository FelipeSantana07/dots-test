import { defineConfig } from 'prisma/config';

// Carrega o .env (Node >= 22) sem depender de bibliotecas extras.
try {
  process.loadEnvFile();
} catch {
  // sem .env: usa as variaveis do ambiente (ex.: CI)
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
