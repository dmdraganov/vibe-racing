import { settings } from '@game/content';
import {
  createProfile,
  settleEvent,
  type EventOutcome,
  type EventReceipt,
  type PlayerProfile,
  type Settlement,
} from '@game/core';

const databaseName = 'afterlight-solo';
const profileStore = 'profiles';
const receiptStore = 'receipts';
const profileId = 'solo';

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(databaseName, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore(profileStore);
      request.result.createObjectStore(receiptStore);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => {
      blocked = true;
      resolve(null);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
  });
}

export async function loadLocalProfile(): Promise<PlayerProfile | null> {
  let database: IDBDatabase | null = null;
  try {
    database = await openDatabase();
    if (!database) return null;
    const request = database
      .transaction(profileStore)
      .objectStore(profileStore)
      .get(profileId);
    const profile = await new Promise<PlayerProfile | undefined>(
      (resolve, reject) => {
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      }
    );
    return profile ?? createProfile(profileId, settings.economy);
  } catch {
    return null;
  } finally {
    database?.close();
  }
}

export async function saveLocalOutcome(
  outcome: EventOutcome
): Promise<Settlement | 'conflict' | 'unavailable'> {
  let database: IDBDatabase | null = null;
  try {
    database = await openDatabase();
    if (!database) return 'unavailable';
    const transaction = database.transaction(
      [profileStore, receiptStore],
      'readwrite',
      { durability: 'strict' }
    );
    return await new Promise((resolve) => {
      let settlement: Settlement | 'conflict' | 'unavailable' = 'unavailable';
      transaction.onabort = () => resolve('unavailable');
      transaction.oncomplete = () => resolve(settlement);

      const profiles = transaction.objectStore(profileStore);
      const receipts = transaction.objectStore(receiptStore);
      const receiptKey = [outcome.eventId, profileId];
      const profile = profiles.get(profileId);
      const receipt = receipts.get(receiptKey);
      // Both reads and any writes are queued within the same active transaction.
      receipt.onsuccess = () => {
        try {
          const current: PlayerProfile | undefined = profile.result;
          const previous: EventReceipt | undefined = receipt.result;
          settlement = settleEvent(
            current ?? createProfile(profileId, settings.economy),
            outcome,
            previous
          );
          if (settlement !== 'conflict' && !previous) {
            profiles.put(settlement.profile, profileId);
            receipts.add(settlement.receipt, receiptKey);
          }
        } catch {
          transaction.abort();
        }
      };
    });
  } catch {
    return 'unavailable';
  } finally {
    database?.close();
  }
}
