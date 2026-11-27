import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';

export const TEST_DATABASE_URL = 'file:./test.db';

/** Recria o banco de teste do zero antes da suite e2e. */
export default function setup() {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`./test.db${suffix}`, { force: true });
  }
  execSync('npx prisma migrate deploy', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
