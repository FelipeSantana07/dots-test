import { resolveTestDatabaseUrl } from './test-database.js';

// Executado antes de cada arquivo de teste e2e: ambiente isolado e previsivel.
process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] = resolveTestDatabaseUrl();
process.env['CORS_ORIGINS'] = 'http://allowed.test';
process.env['TRUST_PROXY'] = 'false';
// Segredo exclusivo de teste: nao usar em nenhum outro ambiente.
process.env['JWT_ACCESS_SECRET'] =
  'test-only-secret-not-for-production-use-0123456789';
process.env['JWT_ISSUER'] = 'dots-store-api';
process.env['JWT_AUDIENCE'] = 'dots-store-clients';
