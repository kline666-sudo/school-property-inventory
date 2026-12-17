import { defineConfig } from '@playwright/test';

// E2E_BASE_URL can point at a file:// build (e.g. file:///path/dist/index.html)
// in sandboxed environments where the browser cannot reach localhost.
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
const useFile = baseURL.startsWith('file:');

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: {
    baseURL,
    // Set PLAYWRIGHT_CHROMIUM_PATH to use a system Chromium instead of the
    // Playwright-downloaded one (e.g. in sandboxed CI images).
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
        : {}),
      ...(useFile ? { args: ['--allow-file-access-from-files'] } : {}),
    },
  },
  ...(useFile
    ? {}
    : {
        webServer: {
          command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173',
          url: 'http://127.0.0.1:4173',
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }),
});
