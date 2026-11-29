import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

import { SqliteRpgStorage } from '@/rpg/rpg-db';
import { ARCADE_STATE_KEY, readGolfReceipt, writeArcadeState } from './arcade-storage.native';
import { PARK_GOLF_HOLES } from './arcade-logic';
import { FREE_GOLF_ROUND_KEY, GOLF_COMPLETION_KEY, golfBest, golfCompletion, golfRecordKey, golfRecordResult } from './free-golf-record';
import { beginGolfSettlement, GOLF_HOLED_NOTE, settleGolf, type PendingGolf } from './golf-settlement';
import type { GolfRound } from './round-save';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  readArcade: vi.fn(),
}));
vi.mock('expo-sqlite', () => ({ openDatabaseSync: mocks.open }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('@/utils/storage', () => ({ storage: { getRaw: mocks.readArcade } }));

const rpgDb = new DatabaseSync(':memory:');
const arcadeDb = new DatabaseSync(':memory:');
const progressKey = 'senior_club_rpg_state_v1';
const times = { fault: '' };

function adapter(db: DatabaseSync, table: 'rpg_kv' | 'storage'): SQLiteDatabase {
  return {
    getFirstSync: (sql: string, ...values: SQLInputValue[]) => db.prepare(sql).get(...values) ?? null,
    runSync: (sql: string, ...values: SQLInputValue[]) => {
      if (table === 'storage' && values[0] === 'receipt-clear' && times.fault === 'arcade transaction') throw new Error('fault in arcade transaction');
      if (table === 'rpg_kv' && values[0] === golfRecordKey(1) && times.fault === 'RPG transaction') throw new Error('fault in RPG transaction');
      if (table === 'rpg_kv' && values[0] === GOLF_COMPLETION_KEY &&
          typeof values[1] === 'string' && values[1].includes('"kind":"pending"') && times.fault === 'pending transaction') throw new Error('fault in pending transaction');
      return db.prepare(sql).run(...values);
    },
    withTransactionSync: (action: () => void) => {
      db.exec('BEGIN');
      try { action(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  } as unknown as SQLiteDatabase;
}

const arcadeRead = (key: string) => arcadeDb.prepare('SELECT value FROM storage WHERE key = ?').get(key)?.value as string | undefined ?? null;
const arcade = adapter(arcadeDb, 'storage');
const rpg = new SqliteRpgStorage(adapter(rpgDb, 'rpg_kv'));
arcadeDb.exec('CREATE TABLE storage (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
rpgDb.exec('CREATE TABLE rpg_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

beforeEach(() => {
  times.fault = '';
  rpgDb.exec('DELETE FROM rpg_kv');
  arcadeDb.exec('DELETE FROM storage');
  mocks.open.mockReturnValue(arcade);
  mocks.readArcade.mockImplementation(arcadeRead);
});

afterAll(() => { rpgDb.close(); arcadeDb.close(); });

it.each(['pending transaction', 'pending committed', 'arcade transaction', 'arcade committed', 'RPG transaction', 'RPG committed'])(
  'resumes %s with one payment, progress update, and record', (fault) => {
    const cup = PARK_GOLF_HOLES[0].cup;
    const tee: GolfRound = { holeIndex: 0, ballPos: PARK_GOLF_HOLES[0].tee, strokes: 0, aimAngle: 0, powerStep: 2, holedBanner: null, lastShotNote: '' };
    const round: GolfRound = { ...tee, ballPos: { x: cup.x, y: cup.y }, strokes: 2, lastShotNote: GOLF_HOLED_NOTE };
    const pending: PendingGolf = { id: 'clear', hole: 1, strokes: 2, playedDate: '2026-11-29', kind: 'pending', roundRaw: JSON.stringify(round) };
    const previousRound = JSON.stringify(tee);
    rpg.setString(FREE_GOLF_ROUND_KEY, previousRound);
    const start = () => beginGolfSettlement(rpg, pending, round, (next, entries) =>
      rpg.guardedWrite(FREE_GOLF_ROUND_KEY, previousRound, JSON.stringify(next), undefined, entries) === 'written');

    const apply = () => settleGolf({
      storage: rpg, completion: pending,
      settleArcade: (id) => {
        const key = `receipt-${id}`;
        if (readGolfReceipt(key)) return true;
        const expected = arcadeRead(ARCADE_STATE_KEY);
        const current = expected === null ? { cp: 350, seals: 2 } : JSON.parse(expected);
        if (!writeArcadeState(expected, JSON.stringify({ cp: current.cp + 180, seals: current.seals + 1 }), key)) return false;
        return times.fault !== 'arcade committed';
      },
      settleRpg: (_quest, entries) => {
        const expected = rpg.readStringStrict(progressKey);
        const value = expected ? JSON.parse(expected) : { bond: 8, acorns: 20 };
        const raw = JSON.stringify({ ...value, bond: value.bond + 8 });
        return rpg.guardedWrite(progressKey, expected, raw, undefined, entries) === 'written' && times.fault !== 'RPG committed';
      },
    });

    times.fault = fault;
    if (fault === 'pending transaction') {
      expect(start()).toBe(false);
      expect(rpg.readStringStrict(FREE_GOLF_ROUND_KEY)).toBe(previousRound);
      expect(golfCompletion(rpg).status).toBe('missing');
    } else {
      expect(start()).toBe(true);
      if (fault !== 'pending committed') {
        if (fault === 'arcade transaction') expect(apply).toThrow();
        else expect(apply()).toBeNull();
      }
    }
    if (fault === 'arcade transaction') expect(arcadeRead(ARCADE_STATE_KEY)).toBeNull();
    if (fault === 'RPG transaction') expect(rpg.readStringStrict(progressKey)).toBeNull();

    times.fault = '';
    if (fault === 'pending transaction') expect(start()).toBe(true);
    expect(apply()?.recordLine).toBe('첫 기록 2타');
    expect(apply()?.recordLine).toBe('첫 기록 2타');
    expect(JSON.parse(arcadeRead(ARCADE_STATE_KEY)!)).toEqual({ cp: 530, seals: 3 });
    expect(JSON.parse(rpg.readStringStrict(progressKey)!)).toEqual({ bond: 16, acorns: 20 });
    expect(golfBest(rpg, 1).value).toBe(2);
    expect(golfBest(rpg, 2).status).toBe('missing');
    rpg.setString(FREE_GOLF_ROUND_KEY, previousRound);
    expect(apply()).toBeNull();
  },
);

it('tracks the first record, improvement, tie, and worse play independently for each hole', () => {
  let previous: number | null = null;
  const updates = [4, 3, 3, 5].map((strokes) => {
    const record = golfRecordResult(previous, strokes);
    previous = record.best;
    return record;
  });
  expect(updates.map(({ best }) => best)).toEqual([4, 3, 3, 3]);
  expect(updates.map(({ line }) => line)).toEqual(['첫 기록 4타', '새 최고 기록 3타 · 이전 기록 4타', '내 최고 기록과 같아요 · 3타', '내 최고 기록 3타']);
  expect(golfRecordResult(null, 5)).toEqual({ best: 5, line: '첫 기록 5타' });
});

it('archives a detached completion only when the fresh shot can be committed atomically', () => {
  const { tee, cup } = PARK_GOLF_HOLES[0];
  const round: GolfRound = {
    holeIndex: 0, ballPos: { x: cup.x, y: cup.y }, strokes: 2, aimAngle: 0, powerStep: 2,
    holedBanner: null, lastShotNote: GOLF_HOLED_NOTE,
  };
  const activeRaw = JSON.stringify({ ...round, ballPos: tee, strokes: 1, lastShotNote: '' });
  const old: PendingGolf = { id: 'old', kind: 'pending', hole: 1, strokes: 2, playedDate: '2026-11-29', roundRaw: JSON.stringify(round) };
  const next = { ...old, id: 'fresh' };
  const archiveKey = `${GOLF_COMPLETION_KEY}_orphaned_${old.id}`;
  const start = () => beginGolfSettlement(rpg, next, round, (shot, entries) =>
    rpg.guardedWrite(FREE_GOLF_ROUND_KEY, activeRaw, JSON.stringify(shot), undefined, entries) === 'written');
  const oldRaw = JSON.stringify(old);
  rpg.setString(FREE_GOLF_ROUND_KEY, old.roundRaw);
  rpg.setString(GOLF_COMPLETION_KEY, oldRaw);
  expect(start()).toBe(false);
  expect(rpg.readStringStrict(archiveKey)).toBeNull();

  rpg.setString(FREE_GOLF_ROUND_KEY, activeRaw);
  times.fault = 'pending transaction';
  expect(start()).toBe(false);
  expect(rpg.readStringStrict(archiveKey)).toBeNull();
  expect(rpg.readStringStrict(FREE_GOLF_ROUND_KEY)).toBe(activeRaw);
  expect(rpg.readStringStrict(GOLF_COMPLETION_KEY)).toBe(oldRaw);

  times.fault = '';
  expect(start()).toBe(true);
  expect(rpg.readStringStrict(archiveKey)).toBe(oldRaw);
  expect(golfCompletion(rpg).value).toEqual(next);
  expect(rpg.readStringStrict(FREE_GOLF_ROUND_KEY)).toBe(next.roundRaw);
});
