import argon2 from 'argon2';

/**
 * S01 - Hash de senha com argon2id.
 * Parametros minimos recomendados pela OWASP (Password Storage Cheat Sheet):
 * memoria 19 MiB, 2 iteracoes, paralelismo 1.
 */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_MIN_LENGTH = 12;
// Limite superior evita DoS: hashear uma "senha" de 1 MB gasta CPU a toa.
export const PASSWORD_MAX_LENGTH = 128;

// Amostra das senhas mais vazadas. Em producao use uma lista maior
// (ex.: top 100k do SecLists) ou a API k-anonymity do Have I Been Pwned.
const COMMON_PASSWORDS = new Set([
  '123456789012',
  'password1234',
  'qwertyuiop12',
  'senha1234567',
  'administrador',
  'iloveyou1234',
  '111111111111',
  'abcdefghijkl',
  'password123!',
  'qwerty123456',
]);

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_OPTIONS);
}

export async function verifyPassword(
  hash: string,
  plain: string,
): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

/** Retorna a lista de problemas da senha (vazia = senha aceita). */
export function checkPasswordPolicy(
  password: string,
  email?: string,
): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(
      `a senha deve ter no minimo ${PASSWORD_MIN_LENGTH} caracteres`,
    );
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    problems.push(
      `a senha deve ter no maximo ${PASSWORD_MAX_LENGTH} caracteres`,
    );
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    problems.push('a senha e muito comum');
  }
  const localPart = email?.split('@')[0]?.toLowerCase();
  if (
    localPart &&
    localPart.length >= 4 &&
    password.toLowerCase().includes(localPart)
  ) {
    problems.push('a senha nao pode conter o e-mail');
  }
  if (new Set(password).size < 5) {
    problems.push('a senha tem caracteres repetidos demais');
  }
  return problems;
}

/**
 * Hash "fantasma" usado quando o e-mail nao existe no login.
 * Assim o tempo de resposta e o mesmo com ou sem usuario
 * (S04 - evita enumeracao de e-mails pelo tempo de resposta).
 */
let dummyHash: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('dummy-password-for-timing-attack-protection');
  return dummyHash;
}
