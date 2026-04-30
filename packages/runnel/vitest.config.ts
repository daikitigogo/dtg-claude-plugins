import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    {
      name: 'md-raw',
      transform(_code: string, id: string) {
        if (id.endsWith('.md')) {
          return {
            code: `export default ${JSON.stringify(_code)};`,
            map: null,
          };
        }
      },
    },
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'lcov'],
    },
  },
});
