import type { Role } from '../generated/prisma/enums.js';

/** Conteudo minimo do access token: nada de dados pessoais no JWT (ele e so base64). */
export interface AccessTokenPayload {
  sub: string;
  role: Role;
}

/** Usuario autenticado anexado em request.user pelo JwtAuthGuard. */
export interface AuthUser {
  sub: string;
  role: Role;
}

export interface TokenPair {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}
