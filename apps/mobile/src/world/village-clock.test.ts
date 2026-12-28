import { describe, expect, it } from 'vitest';
import { villageTime, villageEpoch } from './village-clock';
import { villageLighting } from './time-of-day';

describe('청솔마을의 30분 하루', () => {
  it('uses ten real minutes for each phase, including resume over multiple days', () => {
    const start = 1700000123456;
    const at = (ms: number) => villageTime(start + ms, start);
    expect([0,599999,600000,1199999,1200000,1799999,1800000,4800000].map(ms => at(ms).label))
      .toEqual(['아침','아침','점심','점심','저녁','저녁','아침','저녁']);
    expect(at(1800000)).toEqual(at(0));
    expect(at(-1)).toEqual(at(0));
    expect(villageLighting(at(700000).hour).terrainOpacity).toBe(0);
    expect(villageLighting(at(1450000).hour).lanternOpacity).toBeGreaterThan(0);
    expect(at(1799999).hour).toBeCloseTo(at(0).hour, 4);
    expect(villageLighting(at(1799999).hour).lanternOpacity).toEqual(villageLighting(at(0).hour).lanternOpacity);
  });

  it('preserves first entry across reloads and tolerates unavailable storage', () => {
    const cache = new Map<string, number>();
    const store = { read: () => cache.get('start'), write: (v: number) => cache.set('start', v) };
    expect(villageEpoch(100, store)).toBe(100);
    expect(villageEpoch(200, store)).toBe(100);
    expect(villageEpoch(50, store)).toBe(100);
    expect(villageEpoch(300, { ...store, read: () => { throw Error(); } })).toBe(300);
  });
});
