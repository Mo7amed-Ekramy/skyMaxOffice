import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createStore, AppError } from './store';
import { createPgStore, type PgStore } from './store-pg';
import type { NextRequest } from 'next/server';

const shared = globalThis as typeof globalThis & { officeStorePromise?: Promise<PgStore>; officeStoreVersion?: number; officeEvents?: EventEmitter };
const storeVersion = 7;
async function initStore(): Promise<PgStore> {
  // With DATABASE_URL set (e.g. Neon Postgres), the data lives outside this
  // machine and the app can run on serverless hosting. Without it, the app
  // uses the local SQLite file exactly as before.
  if (process.env.DATABASE_URL) return createPgStore(process.env.DATABASE_URL);
  const roster = resolve(/* turbopackIgnore: true */ 'data/local-office/office.sqlite');
  const filename = process.env.OFFICE_DB_PATH ?? (existsSync(roster) ? roster : 'data/office.sqlite');
  // The SQLite store is synchronous; awaiting its values works the same, so
  // callers always see the async (Postgres) shape of the interface.
  return createStore(resolve(/* turbopackIgnore: true */ filename)) as unknown as PgStore;
}
export function store(): Promise<PgStore> {
  if (shared.officeStorePromise && shared.officeStoreVersion === storeVersion) return shared.officeStorePromise;
  if (shared.officeStorePromise) {
    const previous = shared.officeStorePromise;
    shared.officeStorePromise = undefined;
    void previous.then(old => old.close()).catch(() => {});
  }
  shared.officeStoreVersion = storeVersion;
  shared.officeStorePromise = initStore();
  return shared.officeStorePromise;
}
export function events() { if (!shared.officeEvents) { shared.officeEvents = new EventEmitter(); shared.officeEvents.setMaxListeners(250); } return shared.officeEvents; }
export async function currentUser(request: NextRequest) { return (await store()).userForToken(request.cookies.get('ods_session')?.value ?? ''); }
export async function requireUser(request: NextRequest) { const user = await currentUser(request); if (!user) throw new AppError('UNAUTHENTICATED', 'Please sign in again.', 401); return user; }
