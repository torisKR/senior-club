import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { storage } from '@/utils/storage';

const STATE_KEY = 'senior_club_arcade_state_v1';
const READ = 'SELECT value FROM storage WHERE key = ?';
const WRITE = 'INSERT INTO storage (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';
let database: SQLiteDatabase | undefined;

export { STATE_KEY as ARCADE_STATE_KEY };

export function readGolfReceipt(key: string): string | null {
  return storage.getRaw(key);
}

export function writeArcadeState(expected: string | null, next: string, receiptKey?: string): boolean {
  // Initialize Expo's existing KV table before using its database for a multi-key write.
  storage.getRaw(STATE_KEY);
  const db = database ??= openDatabaseSync('ExpoSQLiteStorage');
  const read = (key: string) => db.getFirstSync<{ value: string }>(READ, key)?.value ?? null;
  let written = false;
  db.withTransactionSync(() => {
    if (read(STATE_KEY) !== expected || (receiptKey && read(receiptKey) !== null)) return;
    db.runSync(WRITE, STATE_KEY, next);
    if (receiptKey) db.runSync(WRITE, receiptKey, 'true');
    written = true;
  });
  return written;
}
