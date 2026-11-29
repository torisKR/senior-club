import type { RpgKeyValueStorage } from '@/rpg/rpg-storage';
import { isGolfRound, loadRoundState } from './round-save';

export const FREE_GOLF_ROUND_KEY = 'senior_club_golf_round_v1';
export const GOLF_COMPLETION_KEY = 'senior_club_golf_completion_v1';

interface GolfCompletionData {
  id: string;
  hole: number;
  strokes: number;
  playedDate: string;
  roundRaw: string;
}

export type GolfCompletion = GolfCompletionData & (
  { kind: 'pending' } | { kind: 'finished'; recordLine: string }
);

function isSerializedRound(raw: string): boolean {
  try { return isGolfRound(JSON.parse(raw)); } catch { return false; }
}

function isGolfCompletion(value: unknown): value is GolfCompletion {
  return typeof value === 'object' && value !== null &&
    'id' in value && typeof value.id === 'string' && /^[\w-]{1,128}$/.test(value.id) &&
    'hole' in value && typeof value.hole === 'number' && Number.isInteger(value.hole) && value.hole >= 1 && value.hole <= 3 &&
    'strokes' in value && typeof value.strokes === 'number' && Number.isInteger(value.strokes) && value.strokes > 0 &&
    'playedDate' in value && typeof value.playedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.playedDate) &&
    'roundRaw' in value && typeof value.roundRaw === 'string' && isSerializedRound(value.roundRaw) &&
    'kind' in value && (value.kind === 'pending' || (value.kind === 'finished' &&
      'recordLine' in value && typeof value.recordLine === 'string'));
}

export function golfCompletion(storage: RpgKeyValueStorage) {
  return loadRoundState(storage, GOLF_COMPLETION_KEY, isGolfCompletion);
}

export function golfRecordKey(hole: number): string {
  return `senior_club_golf_best_v1_${hole}`;
}

export function golfBest(storage: RpgKeyValueStorage, hole: number) {
  return loadRoundState(storage, golfRecordKey(hole), (value): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value > 0);
}

export function golfRecordResult(previous: number | null, strokes: number) {
  if (previous === null) return { best: strokes, line: `첫 기록 ${strokes}타` };
  if (strokes < previous) return { best: strokes, line: `새 최고 기록 ${strokes}타 · 이전 기록 ${previous}타` };
  if (strokes === previous) return { best: previous, line: `내 최고 기록과 같아요 · ${previous}타` };
  return { best: previous, line: `내 최고 기록 ${previous}타` };
}
