import { test as base, expect } from '@playwright/test';
import { mockApi } from './mockApi.ts';

// Every spec's `test`: /api is mocked, and an uncaught page error fails the test. `pageErrors` watches `page`
// only; a test opening a second page pushes that one's errors into it.
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await mockApi(page);
      await use(errors);
      expect(errors, 'uncaught page errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
