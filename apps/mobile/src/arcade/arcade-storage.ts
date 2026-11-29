import { storage } from '@/utils/storage';

export const ARCADE_STATE_KEY = 'senior_club_arcade_state_v1';

export function readGolfReceipt(key: string): string | null {
  return storage.getRaw(key);
}

export function writeArcadeState(expected: string | null, next: string, receiptKey?: string): boolean {
  if (storage.getRaw(ARCADE_STATE_KEY) !== expected || (receiptKey && readGolfReceipt(receiptKey) !== null)) return false;
  storage.set(ARCADE_STATE_KEY, JSON.parse(next));
  if (receiptKey) storage.set(receiptKey, true);
  return true;
}
