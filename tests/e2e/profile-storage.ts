import type { Page } from '@playwright/test';

export function abortNextReceipt(page: Page) {
  return page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (
      this: IDBObjectStore,
      ...args: Parameters<typeof add>
    ) {
      IDBObjectStore.prototype.add = add;
      const request = add.apply(this, args);
      // Interrupt after the receipt write succeeds, before the transaction commits.
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    };
  });
}
