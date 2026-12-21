import { playableVehicles, settings } from '@game/content';
import {
  createProfile,
  settleEvent,
  settleGarage,
  stockVehicle,
  type EventOutcome,
  type EventReceipt,
  type GarageCommand,
  type GarageReceipt,
  type GarageSettlement,
  type PlayerProfile,
  type Settlement,
} from '@game/core';

const databaseName = 'afterlight-solo';
const profileStore = 'profiles';
const receiptStore = 'receipts';
const profileId = 'solo';

type StoredProfile = Omit<PlayerProfile, 'garage'> &
  Partial<Pick<PlayerProfile, 'garage'>>;

// Replaced vehicle slots retain ownership and upgrades, not their old race records.
function replacementId(id: string): string {
  switch (id) {
    case 'm3':
      return 'm3-g80';
    case '350z':
      return '370z';
    case 'supra':
      return '911-gt3-rs-992';
    default:
      return id;
  }
}

// P1.2 stored only ownership. Persist the normalized profile on the next write.
function normalize(profile: StoredProfile | undefined): PlayerProfile {
  if (!profile) return createProfile(profileId, settings.economy);
  return {
    ...profile,
    ownedVehicles: profile.ownedVehicles.map(replacementId),
    garage: Object.fromEntries(
      profile.ownedVehicles.map((id) => [
        replacementId(id),
        profile.garage?.[id] ?? stockVehicle(),
      ])
    ),
  };
}

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion === 0) {
        request.result.createObjectStore(profileStore);
        request.result.createObjectStore(receiptStore);
        return;
      }
      if (oldVersion !== 1 || !request.transaction) return;
      // Only v1 records belong to the NA. The ND reuses the mx5 garage slot.
      const profiles = request.transaction.objectStore(profileStore);
      const read = profiles.get(profileId);
      read.onsuccess = () => {
        const profile: StoredProfile | undefined = read.result;
        if (!profile) return;
        const records = Object.fromEntries(
          Object.entries(profile.records).map(([key, seconds]) => [
            key.replace(/^([^:]+):mx5:/, '$1:mx5-na:'),
            seconds,
          ])
        );
        profiles.put({ ...profile, records }, profileId);
      };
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
    const profile = await new Promise<StoredProfile | undefined>(
      (resolve, reject) => {
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      }
    );
    return normalize(profile);
  } catch {
    return null;
  } finally {
    database?.close();
  }
}

export function saveLocalOutcome(
  outcome: EventOutcome
): Promise<Settlement | 'conflict' | 'unavailable'> {
  return save(outcome.eventId, (profile, previous) => {
    if (previous && 'command' in previous) return 'conflict';
    return settleEvent(profile, outcome, previous, settings.economy);
  });
}

export function saveLocalGarage(
  command: GarageCommand
): Promise<
  GarageSettlement | 'conflict' | 'invalid' | 'insufficient' | 'unavailable'
> {
  return save(command.eventId, (profile, previous) => {
    if (previous && 'outcome' in previous) return 'conflict';
    return settleGarage(
      profile,
      command,
      previous,
      playableVehicles,
      settings.economy
    );
  });
}

async function save<
  T extends
    Settlement | GarageSettlement | 'conflict' | 'invalid' | 'insufficient',
>(
  eventId: string,
  settle: (
    profile: PlayerProfile,
    previous: EventReceipt | GarageReceipt | undefined
  ) => T
): Promise<T | 'unavailable'> {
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
      let settlement: T | 'unavailable' = 'unavailable';
      transaction.onabort = () => resolve('unavailable');
      transaction.oncomplete = () => resolve(settlement);

      const profiles = transaction.objectStore(profileStore);
      const receipts = transaction.objectStore(receiptStore);
      const receiptKey = [eventId, profileId];
      const profile = profiles.get(profileId);
      const receipt = receipts.get(receiptKey);
      // Both reads and any writes are queued within the same active transaction.
      receipt.onsuccess = () => {
        try {
          const previous: EventReceipt | GarageReceipt | undefined =
            receipt.result;
          const normalizedReceipt =
            previous && 'command' in previous
              ? {
                  ...previous,
                  command: {
                    ...previous.command,
                    vehicleId: replacementId(previous.command.vehicleId),
                  },
                }
              : previous;
          settlement = settle(normalize(profile.result), normalizedReceipt);
          if (typeof settlement !== 'string' && !previous) {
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
