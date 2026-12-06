import path from 'node:path';
import { defineConfig } from '@playwright/test';
import base from '../playwright.config.ts';

// Throwaway pixel-identity check for the UI consolidation branch (deleted before its merge): e2e's
// settings (prod build, mocked /api, pinned fonts), its own testDir so check:journeys, pre-push and CI skip it.
// References live outside git: PIXEL_REFS, else the main checkout's ignored .claude/worktrees/pixel-refs.
const REFS = process.env.PIXEL_REFS ?? path.resolve(__dirname, '../../pixel-refs');

export default defineConfig({
  ...base,
  testDir: __dirname,
  outputDir: path.join(__dirname, '../test-results/pixel'),
  snapshotPathTemplate: `${REFS}/{projectName}/{arg}{ext}`,
  expect: { toHaveScreenshot: { maxDiffPixels: 0 } },
  // The style dump forces three states on every control over CDP: slow under load.
  timeout: 120_000,
  webServer: { ...(base.webServer as object), cwd: path.join(__dirname, '..') } as typeof base.webServer,
  projects: base.projects?.map(({ grepInvert, ...p }) => p),
});
