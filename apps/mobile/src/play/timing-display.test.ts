import { expect, it } from 'vitest';

import { JEGI, createJegi, kickJegi, stepJegi } from './jegi-logic';
import { createStones, dropStone, stepStones } from './stones-logic';
import { jegiSpeechCue, jegiTiming, stonesSpeechCue, stonesTiming } from './timing-display';

it('shows the existing slow kick window, and hides it while a whiff is resting', () => {
  let state = kickJegi(createJegi(3, { slow: true, assist: true }));
  const phases = new Set<string>();
  for (let t = 0; t < 5000 && state.phase === 'playing'; t += 8) {
    const timing = jegiTiming(state);
    phases.add(timing);
    if (timing === 'now') expect(kickJegi(state).count).toBe(1);
    if (timing === 'soon' || timing === 'late') expect(kickJegi(state).count).toBe(0);
    state = stepJegi(state, 8);
  }
  expect([...phases]).toEqual(['waiting', 'soon', 'now', 'late']);
  const falling = { ...state, phase: 'playing' as const, vh: -40, h: JEGI.slowWindow.early, cooldownMs: 50 };
  expect(jegiTiming(falling)).toBe('waiting');
});

it('shows the existing stone dwell and proceeds to late without blocking existing drop behavior', () => {
  let state = createStones(3, { slow: true });
  const phases = new Set<string>();
  for (let t = 0; t < 3100; t += 8) {
    const timing = stonesTiming(state);
    phases.add(timing);
    expect(timing === 'now').toBe(state.dwellMs > 0);
    if (timing === 'now' || timing === 'late') expect(dropStone(state).phase).toBe('falling');
    state = stepStones(state, 8);
  }
  expect([...phases]).toEqual(['waiting', 'soon', 'now', 'late']);
});

it('requests stone timing speech once before the existing visual and input window', () => {
  let state = createStones(3, { slow: true });
  let speechStart = -1;
  let speechStarts = 0;
  let speaking = false;
  let windowStart = -1;
  for (let time = 0; time < 2500; time += 8) {
    const speech = stonesSpeechCue(state);
    if (speech && !speaking) {
      speechStarts += 1;
      speechStart = time;
      expect(stonesTiming(state)).toBe('waiting');
    }
    speaking = speech;
    if (stonesTiming(state) === 'now' && windowStart === -1) {
      windowStart = time;
      expect(speech).toBe(true);
    }
    state = stepStones(state, 8);
  }
  expect(speechStart).toBeGreaterThan(0);
  expect(windowStart - speechStart).toBeGreaterThanOrEqual(500);
  expect(speechStarts).toBe(1);
});

it('requests kick timing speech before the existing window without changing the frame used for kicks', () => {
  let state = kickJegi(createJegi(3, { slow: true, assist: true }));
  let previous = false;
  let requests = 0;
  for (let time = 0; time < 3800; time += 8) {
    const speech = jegiSpeechCue(state);
    if (speech && !previous) {
      requests += 1;
      expect(jegiTiming(state)).toBe('waiting');
      expect(kickJegi(state).count).toBe(0);
    }
    previous = speech;
    state = stepJegi(state, 8);
  }
  expect(requests).toBe(1);
});
