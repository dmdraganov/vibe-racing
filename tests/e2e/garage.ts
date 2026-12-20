import { expect, type Page } from '@playwright/test';
import { playableVehicles, settings, type VehicleId } from '@game/content';
import { createProfile, stockVehicle, type PlayerProfile } from '@game/core';

export async function seedGarage(page: Page, profile: PlayerProfile) {
  await expect(page.locator('#local-profile')).toHaveAttribute(
    'data-status',
    'ready'
  );
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('afterlight-solo');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('profiles', 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.objectStore('profiles').put(value, 'solo');
          db.close();
        };
      }),
    profile
  );
}

export async function chooseCar(page: Page, id: VehicleId) {
  // Four-car race fixtures share browser storage across pages.
  if (id !== settings.economy.initialVehicle) {
    const profile = createProfile('solo', settings.economy);
    for (const car of Object.values(playableVehicles)) {
      if (profile.garage[car.id]) continue;
      profile.ownedVehicles.push(car.id);
      profile.garage[car.id] = stockVehicle();
    }
    await seedGarage(page, profile);
  }
  const { name } = playableVehicles[id];
  await page.locator('#choose-car').click();
  await page
    .locator('#garage-options button')
    .filter({ hasText: name })
    .click();
  await page.locator('#garage [value="select"]').click();
  await expect(page.locator('#selected-car')).toHaveText(name);
}
