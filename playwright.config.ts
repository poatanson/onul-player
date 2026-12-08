import { defineConfig } from '@playwright/test';

export default defineConfig({
  outputDir: 'test-results',
  // Electron 창은 포커스·음량 등 전역 상태를 쓰므로 순서대로 실행한다.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  projects: [
    { name: 'unit', testDir: 'tests/unit' },
    { name: 'e2e', testDir: 'tests/e2e' },
    { name: 'packaged', testDir: 'tests/packaged', timeout: 120_000 },
  ],
});
