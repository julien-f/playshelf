// Imported first: mockApi.ts stamps fetchedAt, expiries and NOW from the Node clock, so freeze it too.
export const FIXED = Date.parse('2026-12-01T12:00:00Z');
Date.now = () => FIXED;
