import { describe, expect, it } from 'vitest';
import { villageLighting } from './time-of-day';

const rgba = (hour: number) => villageLighting(hour).tint.match(/[\d.]+/g)!.map(Number);

describe('village daylight', () => {
  it('keeps daytime clear and the night tint translucent', () => {
    expect(rgba(12)[3]).toBe(0);
    expect(rgba(23)[3]).toBeGreaterThan(0);
    expect(rgba(23)[3]).toBeLessThan(0.3);
  });

  it('transitions continuously at dawn, dusk and midnight', () => {
    for (const hour of [0, 5, 7, 9, 17, 19, 21, 24]) {
      const before = rgba(hour - 1 / 60);
      const after = rgba(hour + 1 / 60);
      for (let channel = 0; channel < 3; channel += 1) expect(Math.abs(before[channel] - after[channel])).toBeLessThanOrEqual(2);
      expect(Math.abs(before[3] - after[3])).toBeLessThan(0.01);
    }
  });

  it('changes light through a transition and handles invalid time safely', () => {
    expect(villageLighting(18).tint).not.toBe(villageLighting(17).tint);
    expect(villageLighting(18).tint).not.toBe(villageLighting(19).tint);
    expect(villageLighting(Number.NaN)).toEqual(villageLighting(12));
  });

  it('fades lanterns in at dusk, out at dawn, and keeps them off in daylight', () => {
    expect(villageLighting(12).lanternOpacity).toBe(0);
    expect(villageLighting(18).lanternOpacity).toBeGreaterThan(0);
    expect(villageLighting(23).lanternOpacity).toBeGreaterThan(villageLighting(18).lanternOpacity);
    expect(villageLighting(6).lanternOpacity).toBeLessThan(villageLighting(5).lanternOpacity);
    expect(villageLighting(7).lanternOpacity).toBe(0);
    expect(villageLighting(24).lanternOpacity).toBe(villageLighting(0).lanternOpacity);
  });
});
