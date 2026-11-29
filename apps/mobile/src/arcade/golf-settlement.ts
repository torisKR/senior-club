import type { RpgKeyValueStorage, RpgSaveEntry } from '@/rpg/rpg-storage';

import { PARK_GOLF_HOLES } from './arcade-logic';
import { FREE_GOLF_ROUND_KEY, GOLF_COMPLETION_KEY, golfBest, golfCompletion, golfRecordKey, golfRecordResult, type GolfCompletion } from './free-golf-record';
import { isGolfRound, loadRoundState, type GolfRound, type RoundLoad } from './round-save';

export type PendingGolf = Extract<GolfCompletion, { kind: 'pending' }>;

export const GOLF_HOLED_NOTE = '공이 홀컵 한가운데로 들어갔어요!';

export function matchesGolfCompletion(completion: GolfCompletion, saved: RoundLoad<GolfRound>): boolean {
  if (!saved.value) return false;
  if (completion.roundRaw === saved.raw) return true;
  if (completion.kind !== 'pending') return false;

  // Older builds let players change aim and power while the holed shot was rolling.
  // Recover the same shot only if those are the sole differences.
  const pendingRound: unknown = JSON.parse(completion.roundRaw);
  if (!isGolfRound(pendingRound)) return false;
  return completion.roundRaw === JSON.stringify({
    ...saved.value, aimAngle: pendingRound.aimAngle, powerStep: pendingRound.powerStep,
  });
}

export function golfBanner(strokes: number, par: number): string {
  const delta = strokes - par;
  const title = strokes === 1 ? '축하합니다! 짜릿한 홀인원(Hole-in-One) 달성!'
    : delta < 0 ? `나이스 버디! (${strokes}타 · PAR ${par})`
      : delta === 0 ? `나이스 파(PAR)! (${strokes}타 클리어)` : `홀컵 골인 완료! (${strokes}타 클리어)`;
  return `${title} · +${delta <= 0 ? 180 : 120} CP & 인장 +1 획득!`;
}

export function beginGolfSettlement(
  storage: RpgKeyValueStorage,
  completion: PendingGolf,
  round: GolfRound,
  commit: (round: GolfRound, entries: readonly RpgSaveEntry[]) => boolean,
): boolean {
  const current = golfCompletion(storage);
  if (current.status === 'protected') return false;
  const raw = JSON.stringify(completion);
  const entries: RpgSaveEntry[] = [{ key: GOLF_COMPLETION_KEY, expected: current.raw, value: raw }];
  if (current.status === 'valid' && current.value.kind === 'pending') {
    if (current.value.id === completion.id) return current.raw === raw;
    const saved = loadRoundState(storage, FREE_GOLF_ROUND_KEY, isGolfRound);
    if (saved.status !== 'valid' || matchesGolfCompletion(current.value, saved)) return false;
    // A detached completion cannot be paid safely. Preserve it verbatim when
    // atomically saving the new shot and its own completion ID.
    entries.push({ key: `${GOLF_COMPLETION_KEY}_orphaned_${current.value.id}`, expected: null, value: current.raw });
  }
  return commit(round, entries);
}

export function settleGolf({
  storage, completion, settleArcade, settleRpg,
}: {
  storage: RpgKeyValueStorage;
  completion: PendingGolf;
  settleArcade: (id: string, delta: number, day: string) => boolean;
  settleRpg: (qualifiesForQuest: boolean, entries: readonly RpgSaveEntry[]) => boolean;
}): { recordLine: string; round: GolfRound; raw: string } | null {
  const current = golfCompletion(storage);
  const saved = loadRoundState(storage, FREE_GOLF_ROUND_KEY, isGolfRound);
  if (!saved.value || current.value?.id !== completion.id || !matchesGolfCompletion(current.value, saved)) return null;
  if (current.value.kind === 'finished') return { recordLine: current.value.recordLine, round: saved.value, raw: saved.raw };
  if (current.raw !== JSON.stringify(completion)) return null;
  const hole = PARK_GOLF_HOLES[saved.value.holeIndex];
  if (hole.holeNumber !== completion.hole || saved.value.strokes !== completion.strokes ||
      saved.value.ballPos.x !== hole.cup.x || saved.value.ballPos.y !== hole.cup.y || saved.value.holedBanner !== null) return null;
  const delta = completion.strokes - hole.par;
  if (!settleArcade(completion.id, delta, completion.playedDate)) return null;

  const previous = golfBest(storage, completion.hole);
  const record = golfRecordResult(previous.value, completion.strokes);
  const recordLine = previous.status === 'protected' ? '내 기록을 확인할 수 없어요' : record.line;
  const round = { ...saved.value, holedBanner: golfBanner(completion.strokes, hole.par) };
  const raw = JSON.stringify(round);
  const finished: GolfCompletion = { ...completion, kind: 'finished', recordLine, roundRaw: raw };
  const entries: RpgSaveEntry[] = [
    { key: FREE_GOLF_ROUND_KEY, expected: saved.raw, value: raw },
    { key: GOLF_COMPLETION_KEY, expected: current.raw, value: JSON.stringify(finished) },
  ];
  if (previous.status !== 'protected' && record.best !== previous.value) {
    entries.push({ key: golfRecordKey(completion.hole), expected: previous.raw, value: JSON.stringify(record.best) });
  }
  return settleRpg(completion.hole === 1 && delta <= 0, entries) ? { recordLine, round, raw } : null;
}
