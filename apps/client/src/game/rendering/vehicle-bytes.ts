// Parsed containers belong to a scene; only the original GLB bytes can cross screens.
const bytesBudget = 8 * 1024 * 1024;
const cached = new Map<string, Uint8Array>();
const inFlight = new Map<string, Promise<Uint8Array>>();
let bytesUsed = 0;

export function forgetVehicleBytes(path: string) {
  const bytes = cached.get(path);
  if (!bytes) return;
  bytesUsed -= bytes.byteLength;
  cached.delete(path);
}

export async function vehicleBytes(path: string) {
  const hit = cached.get(path);
  if (hit) {
    cached.delete(path);
    cached.set(path, hit);
    return hit;
  }
  const request = inFlight.get(path);
  if (request) return request;
  const pending = fetch(path, { signal: AbortSignal.timeout(8000) })
    .then(async (response) => {
      if (!response.ok) throw new Error(`GLB: HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength <= bytesBudget) {
        cached.set(path, bytes);
        bytesUsed += bytes.byteLength;
        for (const oldest of cached.keys()) {
          if (bytesUsed <= bytesBudget) break;
          forgetVehicleBytes(oldest);
        }
      }
      return bytes;
    })
    .finally(() => inFlight.delete(path));
  inFlight.set(path, pending);
  return pending;
}
