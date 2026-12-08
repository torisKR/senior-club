import { describe, expect, it } from 'vitest';
import { canRecordLetterWalk, letterWalkingGoal } from '@/world/hud/letter-destination';
import { getMap, MAP_IDS } from '@/world/maps';
import { walkingRoute } from '@/world/hud/walking-route';
import { advanceSlowLetter, letterReply, letterRevision, normalizeSlowLetter, type LetterOutcome } from './slow-letter';

describe('청솔마을의 느린 편지', () => {
  const initial = normalizeSlowLetter(undefined);

  it('lets an older save skip the invitation without locking the story', () => {
    expect(initial).toEqual({ phase: 'invited', dismissed: false });
    const later = advanceSlowLetter(initial, { kind: 'dismiss' });
    expect(normalizeSlowLetter(later)).toEqual({ phase: 'invited', dismissed: true });
    expect(advanceSlowLetter(later, { kind: 'dismiss' })).toBe(later);
    expect(advanceSlowLetter(later, { kind: 'choose', activity: 'walk' })).toEqual({ phase: 'chosen', activity: 'walk', revision: 1 });
  });

  it.each<LetterOutcome>([
    { activity: 'walk' }, { activity: 'fishing', fish: null },
    { activity: 'fishing', fish: 'rockfish' }, { activity: 'garden', crop: 'lettuce' },
  ])('records exactly one outcome and keeps the finished reply after a restart: %j', (outcome) => {
    const chosen = advanceSlowLetter(initial, { kind: 'choose', activity: outcome.activity });
    const event = { kind: 'activity', revision: 1, outcome } as const;
    const reply = advanceSlowLetter(chosen, event);
    expect(reply).toEqual({ phase: 'reply', outcome });
    expect(advanceSlowLetter(reply, event)).toBe(reply);
    const done = advanceSlowLetter(reply, { kind: 'read_reply' });
    expect(normalizeSlowLetter(JSON.parse(JSON.stringify(done)))).toEqual({ phase: 'complete', outcome });
    expect(advanceSlowLetter(done, { kind: 'read_reply' })).toBe(done);
    expect(advanceSlowLetter(done, { kind: 'choose', activity: 'garden' })).toBe(done);
  });

  it('rejects preselection, wrong activity and callbacks from an old selection', () => {
    const old = advanceSlowLetter(initial, { kind: 'choose', activity: 'walk' });
    const garden = advanceSlowLetter(old, { kind: 'choose', activity: 'garden' });
    const backToWalk = advanceSlowLetter(garden, { kind: 'choose', activity: 'walk' });
    const event = { kind: 'activity', revision: 1, outcome: { activity: 'walk' } } as const;
    expect(advanceSlowLetter(initial, event)).toBe(initial);
    expect(advanceSlowLetter(garden, event)).toBe(garden);
    expect(advanceSlowLetter(backToWalk, event)).toBe(backToWalk);
    expect(letterRevision(backToWalk, 'walk')).toBe(3);
    expect(advanceSlowLetter(backToWalk, { ...event, revision: 3 }).phase).toBe('reply');
  });

  it('does not trust tampered result details or empty selection tokens', () => {
    expect(normalizeSlowLetter({ phase: 'reply', outcome: { activity: 'fishing', fish: 'not_a_fish' } })).toBe(initial);
    expect(normalizeSlowLetter({ phase: 'complete', outcome: { activity: 'garden', crop: 'toString' } })).toBe(initial);
    expect(normalizeSlowLetter({ phase: 'chosen', activity: 'walk', revision: 0 })).toBe(initial);
    expect(letterReply({ activity: 'fishing', fish: 'goby' })).toContain('망둑어');
    expect(letterReply({ activity: 'fishing', fish: null })).toContain('빈손');
    expect(letterReply({ activity: 'garden', crop: 'pepper' })).toContain('고추');
  });

  it('points to reachable existing destinations and accepts a deliberate walk only at a bench', () => {
    for (const mapId of MAP_IDS) {
      for (const activity of ['walk', 'fishing', 'garden', 'home'] as const) {
        const goal = letterWalkingGoal(activity, mapId);
        expect(goal).not.toBeNull();
        const map = getMap(goal!.mapId);
        expect(goal!.destination.tiles.some((point) => walkingRoute(map, map.arrival, point).length > 0)).toBe(true);
      }
    }
    const goal = letterWalkingGoal('walk', 'field')!;
    expect(canRecordLetterWalk(goal.mapId, goal.destination.tiles[0])).toBe(true);
    expect(canRecordLetterWalk(goal.mapId, { x: -1, y: -1 })).toBe(false);
  });
});
