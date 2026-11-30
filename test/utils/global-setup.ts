import { execSync } from 'node:child_process';
import { resolveTestDatabaseUrl } from './test-database.js';

/** Recria o banco de teste do zero (drop + migrations) antes da suite e2e. */
export default function setup() {
  execSync('npx prisma migrate reset --force', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: resolveTestDatabaseUrl() },
  });
}
