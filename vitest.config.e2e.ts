import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/utils/global-setup.ts'],
    setupFiles: ['./test/utils/setup-env.ts'],
    // SQLite: um arquivo de teste por vez para evitar disputa pelo banco
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
