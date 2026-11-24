import {defineConfig} from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/team/**/*.test.mjs'], pool: 'forks', maxWorkers: 1,
    fileParallelism: false, testTimeout: 20000, hookTimeout: 30000,
    reporters: ['default', 'json'], outputFile: {json: 'evidence/runs/vitest-results.json'},
    coverage: {
      provider: 'v8', include: ['lib/**/*.js', 'app.js', 'bin/**/*.js'],
      exclude: [], reporter: ['text', 'json', 'json-summary', 'lcov', 'html'],
      reportsDirectory: 'coverage', thresholds: {statements: 100, branches: 100}
    }
  }
});
