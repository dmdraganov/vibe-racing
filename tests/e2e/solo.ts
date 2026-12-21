import { test as base } from '@playwright/test';

// Cover every tab, including those opened by the profile concurrency tests.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(
      (url) => url.pathname.startsWith('/game/'),
      (route) => route.abort()
    );
    await use(context);
  },
});
