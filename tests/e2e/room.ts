import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { rooms } from '@game/protocol';

export async function submitRoom(page: Page, name: string, code?: string) {
  await page.getByLabel('Имя игрока').fill(name);
  if (code) await page.getByLabel('Код комнаты').fill(code);
  await page
    .getByRole('button', {
      name: code ? 'Войти' : 'Создать комнату',
      exact: true,
    })
    .click();
}

export async function joinRoom(
  page: Page,
  name: string,
  code?: string,
  timeout = 30_000
) {
  await page.bringToFront();
  await submitRoom(page, name, code);
  await expect(
    page.getByRole('complementary', { name: 'Игровая комната' })
  ).toBeVisible({ timeout });
  const roomCode = page.locator('#room-code');
  if (code) await expect(roomCode).toHaveText(code);
  else await expect(roomCode).toHaveText(/\S/);
  return roomCode.innerText();
}

export async function unlockNextRoom(host: Page) {
  await host.route(
    (url) => url.pathname.endsWith(`/matchmake/create/${rooms.race}`),
    (route) =>
      route.continue({
        postData: { ...route.request().postDataJSON(), unlockFleet: true },
      }),
    { times: 1 }
  );
}

type Operation =
  | 'hold'
  | 'start'
  | 'night-storm'
  | 'rain'
  | 'storm'
  | 'hit'
  | 'station-hit'
  | 'replay'
  | 'replay-timeout'
  | 'replay-first';

export function roomControl(request: APIRequestContext, code: string) {
  return async (operation: Operation) => {
    const response = await request.post(`/game/__e2e/${code}/${operation}`);
    expect(response.ok(), `${operation}: HTTP ${response.status()}`).toBe(true);
    return response;
  };
}
