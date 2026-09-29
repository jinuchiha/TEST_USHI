import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dates in the UI are formatted in local time; pin the zone so tests are deterministic on every machine/CI runner.
process.env.TZ = 'UTC';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['node_modules/**', 'server/**', 'mobile/**', 'dist/**', '.claude/**'],
    restoreMocks: true,
    testTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['utils.ts', 'components/import/**/*.tsx'],
      reporter: ['text'],
    },
  },
});
