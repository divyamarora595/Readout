import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  timeout: 90_000,
  reporter: 'list',
  snapshotPathTemplate: 'docs/screenshots/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, scale: 'device' } },
  use: { channel: 'chrome', actionTimeout: 5_000, baseURL: 'http://localhost:5179', viewport: { width: 1280, height: 860 } },
  // Test what ships: the built add-on and the built demo.
  webServer: {
    command: 'npm run build && npx vite build demo && npx vite preview demo --port 5179 --strictPort',
    url: 'http://localhost:5179',
  },
});
