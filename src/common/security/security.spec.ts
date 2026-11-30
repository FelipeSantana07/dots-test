import { validateEnv } from '../../config/env.js';
import { canTransition } from '../../orders/order-status.js';
import {
  checkPasswordPolicy,
  hashPassword,
  verifyPassword,
} from './password.js';
import { toPlainText } from './sanitize.js';

describe('politica de senha (S01)', () => {
  it('aceita senha forte', () => {
    expect(checkPasswordPolicy('Correct-Horse-Battery-42')).toEqual([]);
  });

  it.each([
    ['curta', 'Abc-123'],
    ['comum', 'password1234'],
    ['repetitiva', 'aaaaaaaaaaaaaaaa'],
    ['gigante', 'x'.repeat(129)],
  ])('rejeita senha %s', (_label, password) => {
    expect(checkPasswordPolicy(password).length).toBeGreaterThan(0);
  });

  it('rejeita senha que contem o e-mail', () => {
    expect(
      checkPasswordPolicy('fulano-2026-segura', 'fulano@x.com').length,
    ).toBeGreaterThan(0);
  });

  it('gera hash argon2id verificavel e com salt aleatorio', async () => {
    const a = await hashPassword('Correct-Horse-Battery-42');
    const b = await hashPassword('Correct-Horse-Battery-42');
    expect(a).not.toBe(b);
    expect(await verifyPassword(a, 'Correct-Horse-Battery-42')).toBe(true);
    expect(await verifyPassword(a, 'outra')).toBe(false);
    expect(await verifyPassword('hash-corrompido', 'x')).toBe(false);
  });
});

describe('sanitizacao (S12)', () => {
  it.each([
    ['<script>alert(1)</script>Oi', 'Oi'],
    ['<img src=x onerror=alert(1)>Foto', 'Foto'],
    ['<a href="javascript:alert(1)">link</a>', 'link'],
    ['texto puro', 'texto puro'],
  ])('%s -> %s', (input, expected) => {
    expect(toPlainText(input)).toBe(expected);
  });
});

describe('maquina de estados do pedido', () => {
  it('permite o fluxo normal', () => {
    expect(canTransition('PENDING', 'PAID')).toBe(true);
    expect(canTransition('PAID', 'SHIPPED')).toBe(true);
    expect(canTransition('SHIPPED', 'DELIVERED')).toBe(true);
  });

  it('bloqueia saltos e retrocessos', () => {
    expect(canTransition('PENDING', 'DELIVERED')).toBe(false);
    expect(canTransition('DELIVERED', 'PENDING')).toBe(false);
    expect(canTransition('CANCELED', 'PAID')).toBe(false);
  });
});

describe('validacao do ambiente (S21)', () => {
  const base = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/x',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
  };

  it('aceita configuracao valida', () => {
    expect(validateEnv(base).PORT).toBe(3000);
  });

  it('recusa segredo JWT fraco sem vazar o valor na mensagem', () => {
    expect(() =>
      validateEnv({ ...base, JWT_ACCESS_SECRET: 'segredo123' }),
    ).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      validateEnv({ ...base, JWT_ACCESS_SECRET: 'segredo123' }),
    ).not.toThrow(/segredo123/);
  });

  it('recusa configuracao sem banco', () => {
    expect(() => validateEnv({ JWT_ACCESS_SECRET: 'a'.repeat(32) })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('recusa URL antiga do SQLite', () => {
    expect(() =>
      validateEnv({ ...base, DATABASE_URL: 'file:./dev.db' }),
    ).toThrow(/DATABASE_URL/);
  });
});
