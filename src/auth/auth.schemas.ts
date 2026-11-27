import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from '../common/security/password.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('e-mail invalido'));

// Remove caracteres de controle (quebras de linha, NUL etc.) de textos curtos
export const safeName = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .transform((value) => value.replace(/\p{Cc}/gu, ''));

// O limite maximo vale tambem no login, para nao hashear payloads gigantes
const password = z.string().min(1).max(PASSWORD_MAX_LENGTH);

/** strictObject: campos extras (ex.: role) sao rejeitados - S09 */
export const registerSchema = z.strictObject({
  name: safeName,
  email,
  password,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.strictObject({ email, password });
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.strictObject({
  refreshToken: z.string().min(20).max(200),
});
export type RefreshInput = z.infer<typeof refreshSchema>;

export const updateMeSchema = z.strictObject({ name: safeName });
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const changePasswordSchema = z.strictObject({
  currentPassword: password,
  newPassword: password,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
