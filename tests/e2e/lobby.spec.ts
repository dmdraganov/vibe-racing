import { expect, test } from '@playwright/test';

test(
  'два клиента видят вход и выход из общего лобби',
  { tag: '@smoke' },
  async ({ page, context }) => {
    await page.goto('/');
    const status = page.getByRole('status');
    await expect(status).toHaveText('Игроков в лобби: 1 из 4');

    const second = await context.newPage();
    await second.goto('/');
    await expect(status).toHaveText('Игроков в лобби: 2 из 4');
    await expect(second.getByRole('status')).toHaveText(
      'Игроков в лобби: 2 из 4'
    );
    await second.close();
    await expect(status).toHaveText('Игроков в лобби: 1 из 4');
  }
);
