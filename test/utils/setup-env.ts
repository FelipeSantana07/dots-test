// Executado antes de cada arquivo de teste e2e: ambiente isolado e previsivel.
process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] = 'file:./test.db';
process.env['CORS_ORIGINS'] = 'http://allowed.test';
process.env['TRUST_PROXY'] = 'false';
