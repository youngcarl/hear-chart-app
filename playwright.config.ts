import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:5180',
    headless: true,
    // 本地和 GitHub Actions 的 ubuntu-latest 都自带稳定版 Chrome，
    // 用系统浏览器避免额外下载 Chromium。
    channel: 'chrome',
  },
  webServer: {
    command: process.env.OCR_TEST_BUILD === '1'
      ? 'npm run preview -- --host 127.0.0.1 --port 5180 --strictPort'
      : 'npm run dev -- --host 127.0.0.1 --port 5180 --strictPort',
    url: 'http://127.0.0.1:5180',
    reuseExistingServer: !process.env.CI && process.env.OCR_TEST_BUILD !== '1',
    timeout: 60_000,
  },
});
