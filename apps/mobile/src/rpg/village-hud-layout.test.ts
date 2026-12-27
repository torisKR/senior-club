import { describe, expect, it, vi } from 'vitest';

import { LineHeights } from '@/constants/theme';

import { villageHudLayout } from './village-hud-layout';

vi.mock('react-native', () => ({ Platform: { select: (options: { default: unknown }) => options.default } }));

const SCREENS = [[274, 488], [320, 568], [360, 640], [411, 914]] as const;
const TEXTS = [[1, 'standard'], [1, 'large'], [1.3, 'standard'], [1.3, 'large']] as const;
const CASES = SCREENS.flatMap(([width, height]) => TEXTS.flatMap(([fontScale, mode]) =>
  [24, 48].map((bottom) => ({ width, height, fontScale, mode, bottom }))));

function measure({ height, fontScale, mode, bottom }: (typeof CASES)[number]) {
  const caption = LineHeights[mode].caption * fontScale;
  // 상태 카드: 급수 줄 + 활력 막대 + 숫자 두 줄
  const detailTop = 24 + Math.max(132, 16 + 40 + 3 * caption + 2);
  const layout = villageHudLayout({ height, top: 24, bottom, detailTop, captionLine: caption, buttonLine: LineHeights[mode].key * fontScale });
  const button = layout.icon + caption;
  const columnBottom = 32 + 4 * button + 3 * layout.gap;
  return { ...layout, caption, detailTop, button, columnBottom, head: height / 2 - 68, feet: height / 2 + 20 };
}

describe('village HUD on small screens', () => {
  it.each(CASES)('keeps all four buttons above the action controls on $width x $height at $fontScale $mode, inset $bottom', (item) => {
    const { columnBottom, button, tutorialTop } = measure(item);
    const more = Math.max(60, LineHeights[item.mode].key * item.fontScale + 30);
    expect(columnBottom).toBeLessThanOrEqual(item.height - item.bottom - 12 - 96 - 4 - more);
    expect(button).toBeGreaterThanOrEqual(48);
    expect(tutorialTop).toBeGreaterThan(columnBottom);
  });

  it.each(CASES)('does not let a two-line location cover the player on $width x $height at $fontScale $mode, inset $bottom', (item) => {
    const { shortLocation, detailTop, caption, head } = measure(item);
    expect(shortLocation || detailTop + 2 * caption + 12 <= head).toBe(true);
  });

  it('moves the camera only when route guidance would cover the player', () => {
    const shifted = CASES.filter((item) => measure(item).guideFocusY !== 0.5).map(({ width, fontScale }) => `${width} ${fontScale}`);
    expect([...new Set(shifted)]).toEqual(['274 1', '274 1.3', '320 1', '320 1.3', '360 1', '360 1.3']);
    expect(shifted).not.toContain('411 1');
  });

  it('keeps ordinary phones unchanged', () => {
    for (const item of CASES.filter(({ width }) => width >= 360)) {
      expect(measure(item)).toMatchObject({ icon: 52, gap: 8 });
    }
    expect(measure({ width: 360, height: 640, fontScale: 1, mode: 'standard', bottom: 48 })).toMatchObject({ shortLocation: false, guideFocusY: 0.5 });
  });
});
