import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser', outputDir: './test-results', workers: 1,
  timeout: 30000, use: {baseURL: 'http://127.0.0.1:3175', headless: true, trace: 'off', screenshot: 'off'},
  webServer: {command: 'npm run preview', url: 'http://127.0.0.1:3175', reuseExistingServer: false},
});
