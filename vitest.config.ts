import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
  test: {
    // The benchmark's acceptance tests run only against work copies (benchmark/scripts/acceptance.sh).
    exclude: [...configDefaults.exclude, 'benchmark/**'],
  },
});
