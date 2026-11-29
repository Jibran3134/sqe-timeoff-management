export default {
  testRunner: 'vitest',
  vitest: {
    configFile: 'vitest.mutation.config.mjs',
    related: false
  },
  mutate: [
    'lib/model/auto_approval.js',
    'lib/model/leave_request_parameters.js',
    'lib/model/leave_day.js',
    'lib/model/db/leave.js:102:0-109:0',
    'lib/model/db/leave.js:316:0-420:0',
    'lib/model/mixin/user/absence_aware.js:623:0-704:0'
  ],
  reporters: ['clear-text', 'json', 'html'],
  jsonReporter: {
    fileName: 'evidence/runs/mutation/mutation.json'
  },
  htmlReporter: {
    fileName: 'evidence/runs/mutation/index.html'
  },
  thresholds: {
    high: 90,
    low: 80,
    break: 90
  },
  concurrency: 2,
  timeoutMS: 10000,
  tempDirName: '.stryker-tmp',
  ignorePatterns: [
    'evidence/**',
    'coverage/**',
    'dist/**',
    '.sqe/**',
    'playwright-report/**',
    'test-results/**'
  ],
  cleanTempDir: true
};
