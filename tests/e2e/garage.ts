import { expect, type Page } from '@playwright/test';
import { playableVehicles, type VehicleId } from '@game/content';

export async function chooseCar(page: Page, id: VehicleId) {
  const { name } = playableVehicles[id];
  await page.locator('#choose-car').click();
  await page
    .locator('#garage-options button')
    .filter({ hasText: name })
    .click();
  await page.locator('#garage .primary').click();
  await expect(page.locator('#selected-car')).toHaveText(name);
}
