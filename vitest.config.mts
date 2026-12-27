import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,mts}'],
    environment: 'node',
    // How long a test takes depends on how busy the machine is. The clock only ends a test that
    // hangs; it never judges speed.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      include: ['src/**'],
      // Every line and branch of core is run by a test. Keep it so.
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
});
