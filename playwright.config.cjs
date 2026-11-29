const fs = require('node:fs');
const { defineConfig } = require('@playwright/test');

const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

module.exports = defineConfig({
  testDir: 'tests/team/e2e',
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 45000,
  expect: {
    timeout: 10000
  },
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    [
      'json',
      {
        outputFile:
          process.env.SQE_PLAYWRIGHT_JSON_OUTPUT ||
          'evidence/runs/playwright-results.json'
      }
    ]
  ],
  use: {
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
        (process.platform === 'win32' && fs.existsSync(localChrome)
          ? localChrome
          : undefined),
      args: process.env.SQE_ZAP_PROXY
        ? ['--proxy-bypass-list=<-loopback>']
        : []
    },
    proxy: process.env.SQE_ZAP_PROXY
      ? { server: process.env.SQE_ZAP_PROXY }
      : undefined
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium'
      }
    }
  ]
});
