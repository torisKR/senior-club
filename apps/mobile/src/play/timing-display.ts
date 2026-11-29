import { JEGI, jegiWindow, msUntilKickWindow, type JegiState } from './jegi-logic';
import { STONES, msSinceOverTower, msUntilOverTower, type StonesState } from './stones-logic';

export type PlayTiming = 'waiting' | 'soon' | 'now' | 'late';

export function jegiTiming(state: JegiState): PlayTiming {
  if (!state.options.slow || state.phase !== 'playing') return 'waiting';
  const window = jegiWindow(true);
  if (state.vh < 0 && state.h < -window.late) return 'late';
  if (state.cooldownMs > 0) return 'waiting';
  if (state.vh < 0 && state.h <= window.early) return 'now';
  return msUntilKickWindow(state) <= JEGI.cueLeadMs ? 'soon' : 'waiting';
}

export function stonesTiming(state: StonesState): PlayTiming {
  if (!state.slow || state.phase !== 'aiming') return 'waiting';
  if (state.dwellMs > 0) return 'now';
  if (msUntilOverTower(state) <= STONES.cueLeadMs) return 'soon';
  return msSinceOverTower(state) <= STONES.cueLeadMs ? 'late' : 'waiting';
}

// Queue the short utterance before the visual cue. TalkBack needs time to
// start and finish speaking while the original input window keeps moving.
const SPEECH_LEAD_MS = 500;

export function jegiSpeechCue(state: JegiState): boolean {
  if (!state.options.slow || state.phase !== 'playing' || state.cooldownMs > 0) return false;
  const remaining = msUntilKickWindow(state);
  return remaining > JEGI.cueLeadMs && remaining <= SPEECH_LEAD_MS;
}

export function stonesSpeechCue(state: StonesState): boolean {
  if (!state.slow || state.phase !== 'aiming' || state.dwellMs > 0) return false;
  const remaining = msUntilOverTower(state);
  return remaining > STONES.cueLeadMs && remaining <= SPEECH_LEAD_MS;
}

export function timingLabel(timing: PlayTiming, now: string): string {
  if (timing === 'soon') return '준비하세요';
  if (timing === 'now') return now;
  if (timing === 'late') return '박자가 지났어요';
  return '박자를 기다리세요';
}
