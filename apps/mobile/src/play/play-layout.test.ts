import { describe, expect, it, vi } from 'vitest';

import { FontSizes, LineHeights } from '@/constants/theme';

import { MIN_FIELD_HEIGHT, SIDE_LAYOUT, usesSideLayout } from './play-layout';

vi.mock('react-native', () => ({ Platform: { select: (options: { default: unknown }) => options.default } }));

const SCREENS = [[274, 488], [320, 568], [360, 640], [411, 914]] as const;
const TEXTS = [[1, 'standard'], [1, 'large'], [1.3, 'standard'], [1.3, 'large']] as const;
const CASES = SCREENS.flatMap(([width, height]) => TEXTS.map(([fontScale, mode]) => ({ width, height, fontScale, mode })));
type Case = (typeof CASES)[number];

/** 상태 표시줄 24 + 헤더 75, 화면 여백 위 10·옆 16, 3버튼 탐색 영역 48 + 아래 여백 16 */
const CHROME = { header: 99, top: 10, bottom: 64, side: 32 };
const BORDER = 6;
/** 가장 긴 안내와 가장 긴 버튼 문구(느린 모드, 시작 전) */
const STATUS = "제기를 띄운 뒤 '준비' 신호 다음 '지금' 신호가 울리면 차세요. 발은 저절로 따라갑니다.";
const EASY = '느린 모드 켜짐';
const ACTION = '제기 띄우기';
const CUE = '제기를 띄워 시작하세요';

/** Pretendard 한글 폭(0.87em)보다 조금 넉넉하게 잡은 줄 수. 낱말이 길면 음절에서 끊습니다. */
function lines(text: string, size: number, width: number): number {
  const space = size * 0.3;
  let count = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    const length = word.length * size * 0.9;
    if (used > 0 && used + space + length > width) { count += 1; used = 0; }
    used += (used > 0 ? space : 0) + length;
    while (used > width) { count += 1; used -= width; }
  }
  return count;
}

function layout({ width, height, fontScale, mode }: Case) {
  const line = (key: keyof (typeof LineHeights)['standard']) => LineHeights[mode][key] * fontScale;
  const size = (key: keyof (typeof FontSizes)['standard']) => FontSizes[mode][key] * fontScale;
  const inner = { width: width - CHROME.side, height: height - CHROME.header - CHROME.top - CHROME.bottom };
  const side = usesSideLayout(inner.height, line('body') / LineHeights.standard.body);
  if (side) {
    const { gap, buttonPaddingHorizontal, buttonPaddingVertical, buttonMinHeight, fieldFlex } = SIDE_LAYOUT;
    const label = (inner.width - gap) / 2 - 2 * buttonPaddingHorizontal - BORDER;
    const buttons = Math.max(buttonMinHeight, Math.max(lines(EASY, size('key'), label), lines(ACTION, size('key'), label)) * line('key') + 2 * buttonPaddingVertical + BORDER);
    const area = { width: (inner.width - gap) * fieldFlex / (1 + fieldFlex), height: inner.height - buttons - line('caption') - 2 * gap };
    return { side, inner, buttons, field: Math.min(area.height, area.width * 4 / 3) };
  }
  const easyLabel = (inner.width - 10) / 2.3 - 46;
  const actionLabel = (inner.width - 10) * 1.3 / 2.3 - 46;
  const buttons = Math.max(72, 30 + line('key') * Math.max(
    lines(EASY, size('key'), easyLabel), lines(ACTION, size('key'), actionLabel) + lines(CUE, size('key'), actionLabel)));
  const hud = 30 + line('title') + line('caption') + line('body') * lines(STATUS, size('body'), inner.width - 34);
  return { side, inner, buttons, field: Math.min(inner.height - hud - buttons - line('caption') - 30, inner.width * 4 / 3) };
}

describe('play shell layout', () => {
  it.each(CASES)('keeps the board and whole buttons on $width x $height at $fontScale $mode', (item) => {
    const { field, buttons, inner } = layout(item);
    expect(field).toBeGreaterThanOrEqual(MIN_FIELD_HEIGHT);
    expect(buttons).toBeGreaterThanOrEqual(56);
    expect(field + buttons).toBeLessThan(inner.height);
  });

  it('leaves the stacked layout alone on ordinary phones', () => {
    const stacked = CASES.filter((item) => !layout(item).side).map(({ width, fontScale, mode }) => `${width} ${fontScale} ${mode}`);
    expect(stacked).toEqual(['360 1 standard', '411 1 standard', '411 1 large', '411 1.3 standard', '411 1.3 large']);
  });

  it('waits for the first measurement before choosing', () => {
    expect(usesSideLayout(0, 1)).toBe(false);
  });
});
