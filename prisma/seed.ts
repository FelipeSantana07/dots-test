/**
 * Cria (ou promove) o usuario MASTER.
 * Esta e a UNICA forma de criar um MASTER: nao existe rota HTTP para isso (S06).
 *
 * Uso: defina MASTER_EMAIL e MASTER_PASSWORD no .env e rode `npm run db:seed`.
 */
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  checkPasswordPolicy,
  hashPassword,
} from '../src/common/security/password.js';
import { loadEnvFile } from '../src/config/env.js';

loadEnvFile();

const email = process.env['MASTER_EMAIL']?.trim().toLowerCase();
const password = process.env['MASTER_PASSWORD'] ?? '';
const url = process.env['DATABASE_URL'];

if (!email || !url) {
  console.error('Defina MASTER_EMAIL e DATABASE_URL no .env');
  process.exit(1);
}

const problems = checkPasswordPolicy(password, email);
if (problems.length > 0) {
  console.error(`MASTER_PASSWORD invalida:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });

try {
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: 'MASTER', status: 'ACTIVE', passwordHash },
    create: { email, name: 'Master', role: 'MASTER', passwordHash },
  });
  await prisma.auditLog.create({
    data: { action: 'master.seeded', targetType: 'user', targetId: user.id },
  });
  console.log(`MASTER pronto: ${user.email}`);
} finally {
  await prisma.$disconnect();
}
