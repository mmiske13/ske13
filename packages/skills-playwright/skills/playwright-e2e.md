---
name: playwright-e2e
description: Writing, structuring and fixing Playwright end-to-end tests (locators, assertions, fixtures, auth, mocking, flakiness)
requires: ["@playwright/test|playwright"]
---

# Playwright end-to-end tests

## What a good e2e test is
- Tests a user journey through the real UI ("a signed-in user can send money"), not
  implementation details. Unit and component tests cover the details.
- Is independent: every test gets a fresh browser context, so never rely on another test's
  state or order. Create the data a test needs in the test or a fixture.
- Is deterministic: control the backend (mock it, or seed it) so results do not depend on
  shared environments.

## Locators: what a user can see
Prefer, in this order:
1. `page.getByRole('button', { name: 'Send' })` — also checks accessibility
2. `page.getByLabel('Amount')`, `page.getByPlaceholder(...)`
3. `page.getByText('Transfer complete')`
4. `page.getByTestId('balance')` — when nothing visible is stable (configure the attribute
   with `use: { testIdAttribute: 'data-testid' }`)

Avoid CSS chains, XPath, `nth-child` and generated class names. Narrow with chaining and
filters instead:

```ts
const row = page.getByRole('row').filter({ hasText: 'Alice' });
await row.getByRole('button', { name: 'Delete' }).click();
```

## Assertions: web-first, auto-retrying
```ts
await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible();
await expect(page.getByTestId('balance')).toHaveText('€120.00');
await expect(page).toHaveURL(/\/transactions$/);
await expect(page.getByRole('listitem')).toHaveCount(3);
```
- Always `await expect(locator)...`; these retry until the timeout.
- Never `expect(await locator.textContent()).toBe(...)` — it reads once and flakes.
- Never `page.waitForTimeout(...)`. Wait for a visible state, a URL, or a response:
  `await page.waitForResponse('**/api/transfers')` only when the UI shows no state change.
- Use `expect.poll(() => ...)` for values that are not in the DOM.

## Structure
```ts
import { test, expect } from '@playwright/test';

test.describe('transfers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/transfers');
  });

  test('sends money to a contact', async ({ page }) => {
    await page.getByLabel('Recipient').fill('Alice');
    await page.getByLabel('Amount').fill('25');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Transfer sent')).toBeVisible();
  });
});
```
- One behaviour per test; name it as a sentence.
- Use `test.step('...', async () => { ... })` to label long journeys in reports.
- Page objects are fine for repeated flows; keep assertions in the test, not hidden in the
  page object. Prefer fixtures for setup.

## Fixtures
```ts
// fixtures.ts
import { test as base } from '@playwright/test';
import { TransfersPage } from './pages/transfers.page';

export const test = base.extend<{ transfers: TransfersPage }>({
  transfers: async ({ page }, use) => {
    const transfers = new TransfersPage(page);
    await transfers.goto();
    await use(transfers);
  },
});
export { expect } from '@playwright/test';
```

## Authentication: log in once
Use a setup project that saves `storageState`, and make other projects depend on it:

```ts
// auth.setup.ts
import { test as setup, expect } from '@playwright/test';
const authFile = 'playwright/.auth/user.json';

setup('authenticate', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_USER!);
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible();
  await page.context().storageState({ path: authFile });
});
```
```ts
// playwright.config.ts (projects)
projects: [
  { name: 'setup', testMatch: /.*\.setup\.ts/ },
  { name: 'chromium', use: { ...devices['Desktop Chrome'], storageState: 'playwright/.auth/user.json' }, dependencies: ['setup'] },
],
```
- Add `playwright/.auth` to `.gitignore`. Credentials come from environment variables,
  never from the test code.

## Mocking the network
```ts
await page.route('**/api/balance', (route) => route.fulfill({ json: { amount: 120, currency: 'EUR' } }));
await page.route('**/api/transfers', (route) =>
  route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { id: 't1' } }) : route.continue(),
);
```
- Register routes before the action that triggers the request (usually before `goto`).
- Test error states too: `route.fulfill({ status: 500 })`, `route.abort()`.
- Use the `request` fixture for API-level setup or API tests:
  `await request.post('/api/test/seed', { data: {...} })`.

## Config essentials
```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
```

## Debugging flaky or failing tests
- Run one test headed: `npx playwright test transfers.spec.ts --headed`, or the UI mode
  `npx playwright test --ui`; `npx playwright show-trace` for a CI trace.
- Generate locators with `npx playwright codegen <url>` and then clean them up.
- Common causes: asserting on a value read once; actions on elements that re-render (use
  locators, not element handles); shared test data; animations (assert the final state);
  missing mocks hitting a slow real API.
- Do not "fix" flakiness with longer timeouts or retries alone; find the race.

## Avoid
- `page.$`, `page.$$`, `elementHandle` APIs — use locators.
- `test.only` / `test.skip` left in (`forbidOnly` catches `.only` in CI).
- Tests that depend on the clock: use `page.clock.install({ time: new Date('2025-01-01') })`.
- Hard-coded secrets, real payment providers, or production URLs in tests.
