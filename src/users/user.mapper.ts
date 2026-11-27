import type { User } from '../generated/prisma/client.js';

/**
 * S10 - DTO de saida. Lista BRANCA de campos: um campo novo no banco
 * (ex.: passwordHash, failedLoginAttempts) nunca vaza por acidente.
 */
export function toPublicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export type PublicUser = ReturnType<typeof toPublicUser>;
