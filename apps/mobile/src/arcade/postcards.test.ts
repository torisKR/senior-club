import { expect, it } from 'vitest';
import { postcardProgress } from './postcards';
import { INITIAL_ARCADE_STATE, mergeArcadeState } from './arcade-defaults';

it('counts existing wins once across postcards and never consumes progress', () => {
  const state = mergeArcadeState({ ...INITIAL_ARCADE_STATE, parkGolfClears: 9, alkkagiWins: 3, sacheonseongClears: 1 });
  const { current, cards } = postcardProgress(state);
  expect(cards.map(card => card.earned)).toEqual([3, 2, 1]);
  expect(current.goal).toBe(3);
  expect(current.stamps.find(s => !s.done)?.route).toBe('/chat');
  expect(postcardProgress(state).cards).toEqual(cards);
  expect(state.parkGolfClears).toBe(9);
});
it('never locks the last card after completion', () => {
  expect(postcardProgress(INITIAL_ARCADE_STATE).current.earned).toBe(0);
  const { current } = postcardProgress({ parkGolfClears: 5, alkkagiWins: 5, sacheonseongClears: 5 });
  expect(current.complete).toBe(true);
  expect(current.goal).toBe(5);
});
