---
name: playwright-angular
description: Running Playwright against an Angular app (dev server, Angular Material, auth/OIDC, mocking the API, what to e2e test)
requires: ["@playwright/test|playwright", "@angular/core"]
---

# Playwright with Angular

Use together with `playwright-e2e`; this skill covers what is specific to Angular apps.

## Start the app from the config
```ts
// playwright.config.ts
export default defineConfig({
  webServer: {
    command: 'npx ng serve --port 4200',   // or 'npm start'
    url: 'http://localhost:4200',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,                     // the first ng build can be slow
  },
  use: { baseURL: 'http://localhost:4200' },
});
```
- For faster, production-like CI runs, build once and serve the output:
  `command: 'npx ng build && npx serve -s dist/<app>/browser -l 4200'`
  (any static server with an SPA fallback to `index.html` works).
- If the app needs an e2e configuration (mock API URL, no analytics), add an `e2e`
  configuration in `angular.json` and serve with `ng serve --configuration e2e`.

## Waiting
- Do not wait for Angular to be "stable" (no Protractor-style waits). Web-first assertions
  already wait for the rendered result: assert what the user sees.
- After navigation of a lazy route, assert on content of the new page rather than only the
  URL, since the chunk may still be loading.
- With SSR and hydration, interact after the page shows interactive content; if clicks are
  lost right after load, assert a hydrated-only state first.

## Locating Angular Material and CDK components
Material components expose ARIA roles, so role locators work:

| Component | Locator |
|---|---|
| `mat-select` | `page.getByRole('combobox', { name: 'Currency' })`, then `page.getByRole('option', { name: 'EUR' })` |
| `mat-checkbox` / `mat-slide-toggle` | `getByRole('checkbox' / 'switch', { name })` |
| `mat-tab` | `getByRole('tab', { name: 'History' })` |
| `mat-dialog` | `getByRole('dialog')` then locate inside it |
| `mat-autocomplete` | fill the `combobox`, then `getByRole('option', { name })` |
| `mat-table` rows | `getByRole('row').filter({ hasText })` |
| snack bar | `page.getByText('Saved')` or `getByRole('status')` |

Overlays render in the CDK overlay container at the end of `<body>`, so locate options
and dialogs from `page`, not from inside the component.

## Test ids
When no role or label is stable, add `data-testid` in templates for elements tests need:
`<span data-testid="balance">{{ balance() | currency }}</span>`. Keep them on meaningful
elements and name them by purpose, not by layout.

## Authentication (OIDC / OAuth / JWT)
Pick one approach and document it:
1. **Real login once** via a setup project and `storageState` (see `playwright-e2e`) against
   a test identity provider with a test user. Tokens kept in `sessionStorage` are not saved
   by `storageState`; in that case seed them with `page.addInitScript` from the setup
   result, or keep the login in a fixture.
2. **Mocked login** for UI-focused suites: route the token/userinfo endpoints and return
   fixed test tokens, or provide a test-only auth service through an `e2e` build
   configuration. Never ship a bypass in production builds.

## Mocking the backend
- Route `**/api/**` (or the environment's API URL) with `page.route` and keep JSON fixtures
  in `e2e/fixtures/`. Unhandled requests can be made to fail loudly:
  ```ts
  await page.route('**/api/**', (route) => route.fulfill({ status: 501, body: `unmocked ${route.request().url()}` }));
  await page.route('**/api/balance', (route) => route.fulfill({ json: balance })); // later routes win
  ```
- If the app uses an Angular dev-server proxy (`proxy.conf.json`), mocks still apply in the
  browser before the proxy.

## What to cover with e2e vs unit tests
- E2E: critical journeys (sign in, main flows such as sending money, checkout), routing and
  guards across pages, error and empty states the user sees, permissions.
- Not e2e: every form validation message, pure logic, selector/reducer logic — cover those
  in Jest/Vitest/Karma unit and component tests (the Angular team's `angular-developer`
  skill covers them: `ske13 skills add https://github.com/angular/skills`).

## Project layout
```
e2e/
  fixtures/          JSON responses
  pages/             page objects (optional)
  auth.setup.ts
  transfers.spec.ts
playwright.config.ts
```
Keep e2e specs out of the unit test glob (e.g. Jest `testPathIgnorePatterns: ['/e2e/']`) and
`e2e/` out of the app's `tsconfig.app.json`.
