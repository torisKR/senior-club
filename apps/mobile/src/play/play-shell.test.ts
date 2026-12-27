// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlayShellProps } from './play-shell';

type LayoutEvent = { nativeEvent: { layout: { width: number; height: number } } };
type Press = { nativeEvent: { locationX: number } };
const mocks = vi.hoisted(() => ({
  window: { fontScale: 1.3 },
  layouts: [] as ((event: LayoutEvent) => void)[],
  press: null as null | ((event: Press) => void),
}));
vi.mock('react-native', () => {
  const View = ({ children, testID, style, onLayout, onResponderGrant }: {
    children?: ReactNode; testID?: string; style?: unknown; onLayout?: (event: LayoutEvent) => void; onResponderGrant?: (event: Press) => void;
  }) => {
    if (onLayout) mocks.layouts.push(onLayout);
    if (onResponderGrant) mocks.press = onResponderGrant;
    return createElement('div', { 'data-testid': testID, 'data-style': JSON.stringify(style) }, children);
  };
  return {
    View, ScrollView: ({ children }: { children?: ReactNode }) => createElement('div', { 'data-scroll': true }, children),
    AccessibilityInfo: { announceForAccessibility() {} }, AppState: {},
    Platform: { select: (options: { default: unknown }) => options.default },
    StyleSheet: { create: <T,>(styles: T) => styles, absoluteFill: {} },
    useWindowDimensions: () => mocks.window,
  };
});
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@/arcade/round-stars-view', () => ({ RoundStarsView: () => null }));
vi.mock('@/components/game/game-icon', () => ({ GameIcon: () => null }));
vi.mock('@/components/game/pixel-panel', () => ({ PixelPanel: ({ children }: { children?: ReactNode }) => createElement('section', null, children) }));
vi.mock('@/components/ui', () => ({
  Screen: ({ children }: { children?: ReactNode }) => createElement('main', null, children),
  AppText: ({ children }: { children?: ReactNode }) => createElement('span', null, children),
  SeniorButton: ({ label, testID, onPress }: { label: string; testID?: string; onPress: () => void }) =>
    createElement('button', { 'data-testid': testID, onClick: onPress }, label),
}));
vi.mock('@/hooks/use-app-state', () => ({ useAppState: () => ({ largeTextEnabled: true }) }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => true }));
vi.mock('@/rpg/rpg-store', () => ({ useRpg: () => ({}) }));
vi.mock('@/utils/storage', () => ({ storage: {} }));

let root: Root;
let container: HTMLDivElement;
let shell: typeof import('./play-shell').PlayShell;
const onFieldPress = vi.fn();
const find = (id: string) => container.querySelector(`[data-testid="play-${id}"]`);
const props: PlayShellProps = {
  testID: 'play', scoreLabel: '연속 0번', bestLabel: '최고 기록 0번', status: '긴 안내', easy: true, onToggleEasy() {},
  actionLabel: '제기 띄우기', timingText: '제기를 띄워 시작하세요', onAction() {}, onFieldPress, paused: false, onResume() {},
  outcome: null, mastered: false, resultTitle: '', unit: '번', onRetry() {}, children: () => null,
};
const render = () => act(async () => {
  mocks.layouts = [];
  root.render(createElement(shell, { ...props }));
});
/** 바깥 몸통과 놀이판 자리의 크기를 기기가 재어 준 것처럼 알려 줍니다. */
async function measure(body: number, area: { width: number; height: number }) {
  await render();
  await act(async () => mocks.layouts[0]({ nativeEvent: { layout: { width: 242, height: body } } }));
  await render();
  await act(async () => mocks.layouts[1]({ nativeEvent: { layout: area } }));
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('require', () => 1);
  onFieldPress.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  shell = (await import('./play-shell')).PlayShell;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('play shell on a small screen with large text', () => {
  it('scrolls the score panel beside a board that still takes direct taps', async () => {
    await measure(315, { width: 128, height: 174 });
    expect(container.querySelector('[data-scroll]')?.textContent).toContain('긴 안내');
    expect(find('field')).not.toBeNull();
    mocks.press!({ nativeEvent: { locationX: 64 } });
    expect(onFieldPress.mock.calls[0][0]).toBeCloseTo(90, 0);
  });

  it('shows the timing cue once instead of repeating it inside the narrow button', async () => {
    await measure(315, { width: 128, height: 174 });
    expect(find('action')?.textContent).toBe('제기 띄우기');
    expect(container.textContent?.split('제기를 띄워 시작하세요')).toHaveLength(2);
  });

  it('builds a new score panel for the narrow layout so no stacked size carries over', async () => {
    await render();
    const stacked = container.querySelector('section');
    await measure(315, { width: 128, height: 174 });
    expect(stacked).not.toBeNull();
    expect(container.querySelector('section')).not.toBe(stacked);
    expect(find('field')).not.toBeNull();
  });

  it('keeps the stacked panel and two-line button when there is room', async () => {
    await measure(741, { width: 379, height: 313 });
    expect(container.querySelector('[data-scroll]')).toBeNull();
    expect(find('action')?.textContent).toBe('제기 띄우기\n제기를 띄워 시작하세요');
    expect(find('field')).not.toBeNull();
  });
});
