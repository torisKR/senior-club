// @vitest-environment jsdom
import { act, createElement, type ReactNode, type RefCallback, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PARK_GOLF_HOLES, createInitialAlkkagiStones, createSacheonseongBoard, createSacheonseongDeal, findFirstSacheonseongHint } from './arcade-logic';
import { createSeededRandom } from './alkkagi-ai';
import { shotToward } from './alkkagi-physics';
import { resolveAlkkagiTurn } from './alkkagi-turn';
import { buttonShot, rollParkGolfShot, shotFromDrag } from './park-golf-physics';
import { MAX_SACHEONSEONG_STAGE } from './round-save';

const mocks = vi.hoisted(() => {
  const values = new Map<string, string>();
  let nextAttempt = 0;
  type Entry = { key: string; expected: string | null; value: string };
  const writeEntries = (entries: readonly Entry[]) => {
    if (entries.some(({ key, expected }) => (values.get(key) ?? null) !== expected)) return false;
    entries.forEach(({ key, value }) => values.set(key, value));
    return true;
  };
  const storage = {
    supportsGuardedWrites: true,
    guardedWrite: (key: string, expected: string | null, value: string, _backup: unknown, entries: readonly Entry[] = []) => {
      if (!entries.length) return 'unavailable';
      return writeEntries([{ key, expected, value }, ...entries]) ? 'written' : 'conflict';
    },
    getString: (key: string) => values.get(key) ?? null,
    setString: (key: string, value: string) => { values.set(key, value); },
  };
  const rpg = {
    settleFreeParkGolfRpg: vi.fn((_quest: boolean, _npc: string, entries: readonly Entry[]) => writeEntries(entries)),
    completeQuestStep: vi.fn(), recordGameWithNpc: vi.fn(), recordStoryResult: vi.fn(), advanceOnboarding: vi.fn(),
  };
  const arcade = {
    state: { soundEnabled: false, parkGolfClears: 0, parkGolfBestUnderPar: 0 },
    saveReadProtected: false,
    saveWriteFailed: false,
    retrySave: vi.fn(),
    appearance: { putter: 'persimmon', stone: 'black', tile: 'ivory_wood' },
    settleFreeParkGolf: vi.fn((_id: string, _delta: number) => true),
    recordParkGolfClear: vi.fn(), recordAlkkagiWin: vi.fn(), recordSacheonseongClear: vi.fn(), triggerHaptic: vi.fn(),
  };
  const textLayout = { width: 393, fontScale: 1, scale: 3, large: false };
  const animation = {
    reduceMotion: true, values: [] as { value: number }[], stop: vi.fn(), layout: null as null | ((event: { nativeEvent: { layout: { width: number; height: number } } }) => void),
    finish: null as null | ((result: { finished: boolean }) => void),
  };
  // 알까기: TalkBack 여부(조작 방법 기본값)와 바둑판 끌기 제스처
  const a11y = {
    screenReader: true, sendFocus: vi.fn(), announce: vi.fn(),
    active: true,
    primary: null as 'tile' | 'shuffle' | 'complete' | null,
    primaryLayout: 'measured' as 'measured' | 'failed' | 'missing' | 'delayed',
    deferredMeasurement: null as null | (() => void),
    viewport: { top: 0, height: 520, innerReady: true, resultReady: true },
    resultLayout: null as typeof animation.layout,
    screenLayout: null as typeof animation.layout,
    primaryTop: 940,
    scrollTo: vi.fn(({ y }: { y: number }) => { a11y.viewport.top = y; }),
    horizontalScrollTo: vi.fn(),
    horizontalOffset: 0,
    listener: null as null | ((enabled: boolean) => void),
  };
  const gesture = { handlers: null as null | {
    onStartShouldSetPanResponder: (event: { nativeEvent: { locationX: number; locationY: number } }) => boolean;
    onPanResponderGrant: (event: { nativeEvent: { locationX: number; locationY: number } }) => void;
    onPanResponderMove: (event: null, gesture: { dx: number; dy: number }) => void;
    onPanResponderRelease: () => void;
  } };
  // 파크골프: 낭독기가 켜져 있으면 버튼 방식이 기본입니다. pan에는 보드의 끌기 처리기가 담깁니다.
  type Pan = Record<string, (event: { nativeEvent: { locationX: number; locationY: number } }, gesture: { dx: number; dy: number }) => unknown>;
  const golf = { screenReader: true, pan: null as null | Pan };
  return { values, storage, rpg, arcade, textLayout, animation, a11y, gesture, golf, makeAttemptId: () => `attempt-${++nextAttempt}` };
});

type MeasureSuccess = (x: number, y: number, width: number, height: number) => void;
type FocusTarget = 'tile' | 'shuffle' | 'complete' | 'result';
function measuredNode<T extends HTMLElement>(node: T | null, target: FocusTarget | undefined): T | null {
  if (!node || !target) return node;
  const { a11y } = mocks;
  const isPrimary = a11y.primary === target;
  if (isPrimary && a11y.primaryLayout === 'missing') return null;
  return Object.assign(node, {
    measureLayout: (_parent: HTMLElement, success: MeasureSuccess, fail: () => void) => {
      const measured = () => success(0, target === 'result' ? 280 : a11y.primaryTop, 100, 100);
      if (target === 'result' && !a11y.viewport.resultReady) fail();
      else if (!isPrimary || a11y.primaryLayout === 'measured') measured();
      else if (a11y.primaryLayout === 'failed') fail();
      else a11y.deferredMeasurement = measured;
    },
  });
}

vi.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  useWindowDimensions: () => mocks.textLayout,
  Animated: {
    Value: class {
      constructor(public value: number) { mocks.animation.values.push(this); }
      setValue(value: number) { this.value = value; }
      interpolate() { return 0; }
    },
    timing: () => ({ start: (done: typeof mocks.animation.finish) => { mocks.animation.finish = done; }, stop: mocks.animation.stop }),
    parallel: () => ({}),
    sequence: () => ({ start: () => {}, stop: mocks.animation.stop }),
    View: ({ children, testID, style }: { children?: ReactNode; testID?: string; style?: unknown }) =>
      createElement('div', { 'data-testid': testID, 'data-style': JSON.stringify(style) }, children),
  },
  Easing: { linear: (value: number) => value },
  // 한 테스트는 한 화면만 그리므로 두 게임이 같은 끌기 처리기 자리를 나눠 씁니다.
  PanResponder: { create: (config: NonNullable<typeof mocks.golf.pan> & NonNullable<typeof mocks.gesture.handlers>) => {
    mocks.golf.pan = config; mocks.gesture.handlers = config; return { panHandlers: {} };
  } },
  AccessibilityInfo: {
    addEventListener: (event: string, listener: (enabled: boolean) => void) => {
      if (event === 'screenReaderChanged') mocks.a11y.listener = listener;
      return { remove: () => { mocks.a11y.listener = null; } };
    },
    sendAccessibilityEvent: mocks.a11y.sendFocus,
    announceForAccessibility: mocks.a11y.announce,
    isScreenReaderEnabled: () => Promise.resolve(mocks.golf.screenReader && mocks.a11y.screenReader),
  },
  View: ({ children, testID, style, onLayout, accessibilityLabel, importantForAccessibility, ref }: {
    children?: ReactNode; testID?: string; style?: unknown; onLayout?: typeof mocks.animation.layout;
    accessibilityLabel?: string; importantForAccessibility?: string; ref?: RefCallback<HTMLDivElement>;
  }) => {
    if (onLayout) {
      mocks.animation.layout = onLayout;
      if (ref) mocks.a11y.resultLayout = onLayout;
    }
    return createElement('div', {
      'data-testid': testID, 'data-style': JSON.stringify(style), 'aria-label': accessibilityLabel,
      'aria-hidden': importantForAccessibility === 'no-hide-descendants' || undefined,
      ref: ref && ((node: HTMLDivElement | null) => {
        const target = node?.querySelector('[data-testid="sacheonseong-pair-result"]') ? 'result' : 'complete';
        ref(measuredNode(node, target));
      }),
    }, children);
  },
  ScrollView: ({ children, ref, onLayout, onScroll, accessibilityLabel, importantForAccessibility }: {
    children?: ReactNode; ref?: RefObject<{ scrollTo: typeof mocks.a11y.horizontalScrollTo } | null>;
    onLayout?: typeof mocks.animation.layout;
    onScroll?: (event: { nativeEvent: { contentOffset: { x: number } } }) => void;
    accessibilityLabel?: string; importantForAccessibility?: string;
  }) => createElement('div', {
    'aria-label': accessibilityLabel,
    'aria-hidden': importantForAccessibility === 'no-hide-descendants' || undefined,
    ref: ref && ((node: HTMLDivElement | null) => {
      ref.current = node ? { scrollTo: mocks.a11y.horizontalScrollTo } : null;
      if (node) {
        onLayout?.({ nativeEvent: { layout: { width: mocks.textLayout.width - 32, height: 260 } } });
        onScroll?.({ nativeEvent: { contentOffset: { x: mocks.a11y.horizontalOffset } } });
      }
    }),
  }, children),
  Pressable: ({ children, testID, onPress, accessibilityLabel, accessibilityState, disabled, style, ref }: {
    ref?: React.Ref<HTMLButtonElement>; children?: ReactNode; testID?: string; onPress?: () => void; accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean }; disabled?: boolean; style?: unknown;
  }) => createElement('button', {
    'data-testid': testID, 'data-style': JSON.stringify(typeof style === 'function' ? style({ pressed: false }) : style), 'aria-label': accessibilityLabel,
    'aria-pressed': accessibilityState?.selected, disabled, onClick: onPress,
    ref: typeof ref === 'function' ? (node: HTMLButtonElement | null) => ref(measuredNode(
      node, testID?.startsWith('sacheonseong-tile-') ? 'tile' : undefined,
    )) : ref,
  }, children),
}));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-crypto', () => ({ randomUUID: () => mocks.makeAttemptId() }));
vi.mock('@/components/ui', () => ({
  Screen: ({ children, scrollViewProps, scrollRef }: {
    children?: ReactNode;
    scrollViewProps?: {
      scrollEnabled?: boolean;
      onLayout?: typeof mocks.animation.layout;
      onScroll?: (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
    };
    scrollRef?: RefObject<{ getInnerViewRef: () => HTMLElement | null; scrollTo: typeof mocks.a11y.scrollTo } | null>;
  }) => createElement('main', {
    'data-scroll-enabled': String(scrollViewProps?.scrollEnabled ?? true),
    ref: scrollRef && ((node: HTMLElement | null) => {
      const { viewport, scrollTo } = mocks.a11y;
      scrollRef.current = node ? { getInnerViewRef: () => viewport.innerReady ? node : null, scrollTo } : null;
      mocks.a11y.screenLayout = scrollViewProps?.onLayout ?? null;
      if (node) {
        scrollViewProps?.onLayout?.({ nativeEvent: { layout: { width: mocks.textLayout.width, height: viewport.height } } });
        scrollViewProps?.onScroll?.({ nativeEvent: { contentOffset: { y: viewport.top } } });
      }
    }),
  }, children),
  Card: ({ children }: { children?: ReactNode }) => createElement('section', null, children),
  AppText: ({ children, style, variant, testID, accessibilityLiveRegion }: {
    children?: ReactNode; style?: unknown; variant?: string; testID?: string; accessibilityLiveRegion?: string;
  }) => createElement('span', {
    'data-style': JSON.stringify(style), 'data-variant': variant, 'data-testid': testID, 'aria-live': accessibilityLiveRegion,
  }, children),
  SeniorButton: ({ label, leftAccessory, onPress, testID, accessibilityLabel, ref }: {
    label: string; leftAccessory?: ReactNode; onPress: () => void; testID?: string;
    accessibilityLabel?: string; ref?: RefCallback<HTMLButtonElement>;
  }) => createElement('button', {
    'data-testid': testID, 'data-has-icon': Boolean(leftAccessory), onClick: onPress,
    'aria-label': accessibilityLabel, ref: ref && ((node: HTMLButtonElement | null) => ref(measuredNode(node, 'shuffle'))),
  }, label),
}));
vi.mock('@/constants/theme', () => ({
  LineHeights: { large: { caption: 27 }, standard: { caption: 23 } },
  FontWeights: { strong: 'bold', emphasis: 'bold' }, Layout: { screenPadding: 16, maxContentWidth: 720 },
  Radius: { sm: 4, md: 8, lg: 12, pill: 999 }, Spacing: { xs: 4, sm: 8, md: 16, xxxl: 48 },
}));
vi.mock('@/audio/sound-manager', () => ({ playSfx: vi.fn() }));
vi.mock('@/hooks/use-app-state', () => ({ useAppState: () => ({ largeTextEnabled: mocks.textLayout.large }) }));
vi.mock('@/fx/pixel-fx', () => ({ PixelFx: () => null }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => mocks.animation.reduceMotion }));
vi.mock('@/rpg/companion-coach', () => ({ CompanionCoach: () => null }));
vi.mock('@/rpg/companion-lines', () => ({ GAME_COACH: { parkgolf: 'captain', alkkagi: 'choi', sacheonseong: 'tea' } }));
vi.mock('@/rpg/rpg-store', () => ({ useRpg: () => mocks.rpg }));
vi.mock('@/rpg/rpg-db', () => ({ getRpgStorage: () => mocks.storage }));
vi.mock('./arcade-store', () => ({ useArcade: () => mocks.arcade }));
vi.mock('@/world/use-world-active', () => ({ useWorldActive: () => mocks.a11y.active }));
vi.mock('@/audio/focused-background-audio', () => ({ FocusedBackgroundAudio: () => null }));
vi.mock('@/audio/bgm', () => ({ BGM_CLUB_LOUNGE: 1 }));
vi.mock('./postcard-album', () => ({ PostcardResult: () => null }));
vi.mock('./round-stars-view', () => ({ RoundStarsView: () => null }));

let root: Root;
let container: HTMLDivElement;
let screens: typeof import('./park-golf-screen') & typeof import('./alkkagi-screen') & typeof import('./sacheonseong-screen');

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('require', () => 1);
  mocks.values.clear();
  localStorage.clear();
  mocks.animation.reduceMotion = true;
  mocks.animation.values = [];
  mocks.animation.layout = null;
  mocks.animation.finish = null;
  mocks.a11y.screenReader = true;
  Object.assign(mocks.a11y, {
    primary: null, primaryLayout: 'measured', deferredMeasurement: null, primaryTop: 20,
    active: true, screenLayout: null, resultLayout: null, horizontalOffset: 0, listener: null,
  });
  Object.assign(mocks.a11y.viewport, { top: 0, height: 520, innerReady: true, resultReady: true });
  mocks.gesture.handlers = null;
  Object.assign(mocks.golf, { screenReader: true, pan: null });
  mocks.arcade.saveReadProtected = false;
  mocks.arcade.saveWriteFailed = false;
  Object.assign(mocks.textLayout, { width: 393, fontScale: 1, large: false });
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  screens = {
    ...await import('./park-golf-screen'),
    ...await import('./alkkagi-screen'),
    ...await import('./sacheonseong-screen'),
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.parentNode?.removeChild(container);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(component: () => ReactNode) {
  await act(async () => root.render(createElement(component)));
}
async function press(id: string) {
  const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  expect(button, `missing ${id}`).not.toBeNull();
  await act(async () => button!.click());
}
async function pressLabel(label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  expect(button, `missing ${label}`).toBeDefined();
  await act(async () => button!.click());
}
const saved = (key: string) => JSON.parse(mocks.values.get(key) ?? 'null');

async function matchLastSacheonseongPair(storyChapter?: string, lastRow = 0) {
  const board = createSacheonseongBoard().map((row) => row.map((cell) => ({
    ...cell, motifId: cell.row === lastRow && cell.col < 2 ? 'crane' : null,
  })));
  const roundKey = storyChapter ? `senior_club_tile_round_v1_story_${storyChapter}` : 'senior_club_tile_round_v1';
  mocks.values.set(roundKey, JSON.stringify({
    stageNum: 1, board, combo: 11, maxCombo: 11, statusMessage: '마지막 두 장', storyAttemptId: storyChapter ? 'last-pair' : undefined,
  }));
  mocks.rpg.recordStoryResult.mockReturnValue(true);
  await render(() => createElement<{ storyChapter?: string }>(screens.SacheonseongTileScreen, { storyChapter }));
  await press(`sacheonseong-tile-${lastRow}-0`);
  await press(`sacheonseong-tile-${lastRow}-1`);
  await flushFocus();
}

async function flushFocus() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => vi.advanceTimersByTimeAsync(20));
  }
}

const tileRoundKey = 'senior_club_tile_round_v1';
async function reachNoPairBoard() {
  mocks.values.set(tileRoundKey, JSON.stringify({
    stageNum: 2, board: createSacheonseongDeal(2).board, combo: 0, maxCombo: 0, statusMessage: '2국',
  }));
  await render(screens.SacheonseongTileScreen);
  const pairs = [
    ['0-1', '0-4'], ['0-5', '1-1'], ['1-0', '3-0'], ['1-4', '1-5'],
    ['0-0', '2-4'], ['2-0', '2-5'], ['2-1', '3-5'], ['3-1', '3-2'],
  ];
  for (const [first, second] of pairs) {
    await press(`sacheonseong-tile-${first}`);
    await press(`sacheonseong-tile-${second}`);
  }
}

const stonePlace = (id: string): { left: number; top: number } => Object.assign({}, ...JSON.parse(
  container.querySelector(`[data-testid="alkkagi-stone-${id}"]`)!.getAttribute('data-style')!).flat(Infinity).filter(Boolean));
const stoneLeft = (id: string) => stonePlace(id).left;
const stoneTop = (id: string) => stonePlace(id).top;

function contrastRatio(a: string, b: string) {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map((offset) => {
      const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('arcade screens', () => {
  it.each(['ParkGolfArcadeScreen', 'AlkkagiBoardScreen', 'SacheonseongTileScreen'] as const)(
    'warns about protected arcade records in %s', async (screen) => {
      mocks.arcade.saveReadProtected = true;
      await render(screens[screen]);
      expect(container.textContent).toContain('기존 대국 기록을 읽지 못해 덮어쓰지 않았어요');
    },
  );
  it('offers a save retry after a write failure', async () => {
    mocks.arcade.saveWriteFailed = true;
    await render(screens.ParkGolfArcadeScreen);
    expect(container.textContent).toContain('대국 기록을 저장하지 못했어요');
    await pressLabel('다시 저장');
    expect(mocks.arcade.retrySave).toHaveBeenCalledOnce();
  });
  it.each([
    ['golf', 'ParkGolfArcadeScreen', 'parkgolf-power-2', '힘마다 예상 결과를 보고 고르세요', '현재 홀'],
    ['alkkagi', 'AlkkagiBoardScreen', 'alkkagi-power-strong', '힘 80% · 가까운 돌 밀어내기', '나 (흑석 ★)'],
  ] as const)('keeps %s power descriptions readable and stacks controls for larger text', async (_, screen, selectedId, description, scoreLabel) => {
    Object.assign(mocks.textLayout, { width: 320, fontScale: 2, large: true });
    await render(screens[screen]);
    const selected = container.querySelector<HTMLElement>(`[data-testid="${selectedId}"]`)!;
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    const buttonStyles = JSON.parse(selected.getAttribute('data-style')!);
    expect(buttonStyles[0].minHeight).toBeGreaterThanOrEqual(48);
    expect(buttonStyles[0].height).toBeUndefined();
    expect(buttonStyles[1]).toMatchObject({ flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch' });
    expect(JSON.parse(selected.parentElement!.getAttribute('data-style')!)[1]).toMatchObject({ flexDirection: 'column' });

    const caption = selected.querySelector<HTMLElement>('[data-variant="caption"]')!;
    const captionStyle = JSON.parse(caption.getAttribute('data-style')!);
    expect(captionStyle).toMatchObject({ color: '#FFFFFF', textAlign: 'center' });
    expect(captionStyle.fontSize).toBeUndefined();
    expect(contrastRatio(captionStyle.color, buttonStyles[2].backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(container.textContent).toContain(description);
    const score = [...container.querySelectorAll('span')].find((text) => text.textContent === scoreLabel)!;
    const scoreStyles = JSON.parse(score.parentElement!.getAttribute('data-style')!);
    const scoreBox = Array.isArray(scoreStyles) ? scoreStyles[0] : scoreStyles;
    expect(scoreBox).toMatchObject({ alignSelf: 'stretch' });
    expect(scoreBox.flex).toBeUndefined();
  });

  it('stacks controls for the in-app large-text setting even at the default system scale', async () => {
    mocks.textLayout.large = true;
    await render(screens.AlkkagiBoardScreen);
    const button = container.querySelector<HTMLElement>('[data-testid="alkkagi-opponent-18k"]')!;
    expect(JSON.parse(button.parentElement!.getAttribute('data-style')!)[1]).toMatchObject({ flexDirection: 'column' });
  });

  it.each([
    { width: 320, fontScale: 2, large: false },
    { width: 393, fontScale: 1, large: true },
  ])('stacks Sacheonseong tools for narrow or enlarged text', async (layout) => {
    Object.assign(mocks.textLayout, layout);
    await render(screens.SacheonseongTileScreen);
    const hint = container.querySelector<HTMLElement>('[data-testid="btn-sacheonseong-hint"]')!;
    const wrapperStyle = JSON.parse(hint.parentElement!.getAttribute('data-style')!);
    const rowStyle = JSON.parse(hint.parentElement!.parentElement!.getAttribute('data-style')!);
    expect(wrapperStyle).toMatchObject({ flexGrow: 0, flexShrink: 0, alignSelf: 'stretch' });
    expect(rowStyle[1]).toMatchObject({ flexDirection: 'column' });
    await press('btn-sacheonseong-hint');
    expect(container.querySelector('[data-testid="sacheonseong-path-segment-0"]')).not.toBeNull();
    expect(container.querySelector('[data-testid^="sacheonseong-match-end-"]')).toBeNull();
  });

  it('preserves a golf round on reselect, confirms switching, and plays the displayed preview', async () => {
    await render(screens.ParkGolfArcadeScreen);
    const hole = PARK_GOLF_HOLES[0];
    const preview = rollParkGolfShot(hole, hole.tee, buttonShot(hole, hole.tee, 0, 2));
    expect(container.textContent).toContain(`예상 정지 위치에서 홀컵까지 ${preview.distanceToCup}m`);
    for (const power of [1, 2, 3] as const) {
      const result = rollParkGolfShot(hole, hole.tee, buttonShot(hole, hole.tee, 0, power));
      const option = container.querySelector(`[data-testid="parkgolf-power-${power}"]`)!;
      expect(option.getAttribute('aria-label')).toContain(result.holed ? '예상 홀인' : `예상 ${result.distanceToCup}m 남음`);
    }
    const stopStyle = JSON.parse(container.querySelector('[data-testid="parkgolf-predicted-stop"]')!.getAttribute('data-style')!);
    expect(stopStyle[1]).toEqual({ left: `${preview.finalPos.x}%`, top: `${preview.finalPos.y}%` });
    const bunkerStyle = JSON.parse(container.querySelector('[data-testid="parkgolf-bunker"]')!.getAttribute('data-style')!);
    const cupStyle = JSON.parse(container.querySelector('[data-testid="parkgolf-cup"]')!.getAttribute('data-style')!);
    expect(bunkerStyle[1]).toEqual({ left: '56%', top: '33%', width: '24%', height: '30%' });
    expect(cupStyle[1]).toEqual({ left: '43.5%', top: '11.5%', width: '13%', height: '13%' });
    await press('btn-parkgolf-shoot');
    expect(saved('senior_club_golf_round_v1').ballPos).toEqual(preview.finalPos);
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
    await press('parkgolf-hole-1');
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
    expect(container.querySelector('[data-testid="arcade-change-confirmation"]')).toBeNull();
    await press('parkgolf-hole-2');
    expect(container.textContent).toContain('현재 홀의 진행이 사라집니다');
    await pressLabel('계속하기');
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
    await press('parkgolf-hole-2');
    await pressLabel('바꾸기');
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ holeIndex: 1, strokes: 0, ballPos: PARK_GOLF_HOLES[1].tee });
    const bumperStyle = JSON.parse(container.querySelector('[data-testid="parkgolf-bumper"]')!.getAttribute('data-style')!);
    expect(bumperStyle[1]).toEqual({ left: '20%', top: '42%', width: '16%' });
  });

  it('stops a moving golf ball at its saved result when reduced motion is enabled', async () => {
    mocks.animation.reduceMotion = false;
    await render(screens.ParkGolfArcadeScreen);
    expect(mocks.animation.layout).not.toBeNull();
    await act(async () => mocks.animation.layout!({ nativeEvent: { layout: { width: 300, height: 200 } } }));
    await press('btn-parkgolf-shoot');
    // 치는 순간 타수와 멈출 자리가 저장됩니다(굴리는 중 앱이 꺼져도 타가 남음). 화면의 공은 아직 구르는 중입니다.
    const hole = PARK_GOLF_HOLES[0];
    const result = rollParkGolfShot(hole, hole.tee, buttonShot(hole, hole.tee, 0, 2)).finalPos;
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ ballPos: result, strokes: 1 });
    expect(container.textContent).toContain('공이 굴러가고 있어요');
    expect(mocks.animation.values[1].value).not.toBeCloseTo(result.y * 2);
    mocks.animation.reduceMotion = true;
    await render(screens.ParkGolfArcadeScreen);
    expect(saved('senior_club_golf_round_v1').ballPos).toEqual(result);
    expect(mocks.animation.values[0].value).toBeCloseTo(result.x * 3);
    expect(mocks.animation.values[1].value).toBeCloseTo(result.y * 2);
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
  });

  it('freezes shot controls and preserves the settlement snapshot while the ball rolls into the cup', async () => {
    const key = 'senior_club_golf_round_v1';
    const journalKey = 'senior_club_golf_completion_v1';
    const hole = PARK_GOLF_HOLES[0];
    mocks.values.set(key, JSON.stringify({
      holeIndex: 0, ballPos: { x: hole.cup.x + 3, y: hole.cup.y + 12 }, strokes: 1,
      aimAngle: 0, powerStep: 1, holedBanner: null, lastShotNote: '계속',
    }));
    mocks.animation.reduceMotion = false;
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(container.textContent).toContain('공이 굴러가고 있어요');
    const pending = saved(journalKey);
    expect(pending.kind).toBe('pending');
    expect(container.querySelector<HTMLButtonElement>('[aria-label="오른쪽 15도"]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-testid="parkgolf-power-3"]')?.disabled).toBe(true);
    await press('parkgolf-power-3');
    expect(mocks.values.get(key)).toBe(pending.roundRaw);

    mocks.animation.reduceMotion = true;
    await render(screens.ParkGolfArcadeScreen);
    expect(container.textContent).toContain('첫 기록 2타');
    expect(saved(journalKey)).toMatchObject({ kind: 'finished', id: pending.id });
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledOnce();
    expect(mocks.rpg.settleFreeParkGolfRpg).toHaveBeenCalledOnce();
  });

  it.each(['aim', 'newer shot'] as const)('reopens an interrupted settlement with changed %s safely', async (change) => {
    const key = 'senior_club_golf_round_v1';
    const journalKey = 'senior_club_golf_completion_v1';
    const hole = PARK_GOLF_HOLES[0];
    const tee = {
      holeIndex: 0, ballPos: { x: hole.cup.x + 3, y: hole.cup.y + 12 }, strokes: 1,
      aimAngle: 0, powerStep: 1, holedBanner: null, lastShotNote: '계속',
    };
    const holed = {
      ...tee, ballPos: { x: hole.cup.x, y: hole.cup.y }, strokes: 2, lastShotNote: '공이 홀컵 한가운데로 들어갔어요!',
    };
    const pending = { id: 'interrupted', kind: 'pending', hole: 1, strokes: 2, playedDate: '2026-11-29', roundRaw: JSON.stringify(holed) };
    const savedRound = { ...holed, aimAngle: 15, powerStep: 3, strokes: change === 'aim' ? 2 : 3 };
    mocks.values.set(key, JSON.stringify(savedRound));
    mocks.values.set(journalKey, JSON.stringify(pending));

    await render(screens.ParkGolfArcadeScreen);
    if (change === 'newer shot') {
      expect(mocks.arcade.settleFreeParkGolf).not.toHaveBeenCalled();
      expect(saved(journalKey)).toEqual(pending);
      expect(saved(key)).toEqual(savedRound);
      await press('btn-parkgolf-replay-hole');
      expect(saved(key)).toMatchObject({ strokes: 0, ballPos: hole.tee });
      await press('parkgolf-power-1');
      await press('btn-parkgolf-shoot');
      await press('parkgolf-power-2');
      await press('btn-parkgolf-shoot');
      expect(container.textContent).toContain('첫 기록 2타');
      const current = saved(journalKey);
      expect(current).toMatchObject({ kind: 'finished', strokes: 2 });
      expect(current.id).not.toBe(pending.id);
      expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledExactlyOnceWith(current.id, 2 - hole.par, expect.any(String));
      expect(mocks.rpg.settleFreeParkGolfRpg).toHaveBeenCalledOnce();
      expect(saved(`${journalKey}_orphaned_${pending.id}`)).toEqual(pending);
      await act(async () => root.unmount());
      root = createRoot(container);
      await render(screens.ParkGolfArcadeScreen);
      expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledOnce();
      return;
    }
    expect(container.textContent).toContain('첫 기록 2타');
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledExactlyOnceWith('interrupted', 2 - hole.par, '2026-11-29');
    expect(saved(key)).toMatchObject({ aimAngle: 15, powerStep: 3 });
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(screens.ParkGolfArcadeScreen);
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledOnce();
    await press('btn-parkgolf-replay-hole');
    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.values.set(key, JSON.stringify(tee));
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(container.textContent).toContain('내 최고 기록과 같아요 · 2타');
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledTimes(2);
    expect(mocks.rpg.settleFreeParkGolfRpg).toHaveBeenCalledTimes(2);
    expect(saved(journalKey)).toMatchObject({ kind: 'finished', strokes: 2 });
    expect(saved(journalKey).id).not.toBe('interrupted');
  });

  it.each([
    ['ParkGolfArcadeScreen', 'btn-parkgolf-mode', 'btn-parkgolf-shoot', 'parkgolf'],
    ['AlkkagiBoardScreen', 'alkkagi-mode-buttons', 'btn-alkkagi-flick', 'alkkagi'],
  ] as const)('keeps the selected controls and reports a failed settings write in %s', async (screen, toggle, action, game) => {
    mocks.golf.screenReader = false;
    const key = `senior_club_${game}_input_v1`;
    const write = Storage.prototype.setItem;
    const fault = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, raw) {
      if (name === key) throw new Error('Injected settings write failure');
      write.call(this, name, raw);
    });
    await render(screens[screen]);
    const selectedAction = () => container.querySelector(`[data-testid="${action}"]`);
    expect(selectedAction()).toBeNull();
    await press(toggle);
    expect(selectedAction()).not.toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
    const warning = '조작을 저장하지 못했어요. 다시 선택해 주세요.';
    expect(container.textContent).toContain(warning);

    fault.mockRestore();
    // Golf offers the opposite mode on its toggle, then button mode again.
    if (game === 'parkgolf') await press(toggle);
    await press(toggle);
    expect(container.textContent).not.toContain(warning);
    expect(localStorage.getItem(key)).toBe('"button"');
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(screens[screen]);
    expect(selectedAction()).not.toBeNull();
  });

  it('shoots the golf ball by pulling back on the course and releasing', async () => {
    mocks.golf.screenReader = false;
    await render(screens.ParkGolfArcadeScreen);
    expect(container.querySelector('[data-testid="btn-parkgolf-shoot"]')).toBeNull();
    await act(async () => mocks.animation.layout!({ nativeEvent: { layout: { width: 300, height: 200 } } }));
    const pan = mocks.golf.pan!;
    // 보드 300x200에서 1홀 티(50%, 84%)는 (150, 168)입니다.
    const onBall = { nativeEvent: { locationX: 150, locationY: 160 } };
    const farFromBall = { nativeEvent: { locationX: 150, locationY: 60 } };
    // 공에서 먼 곳을 쓸면(화면 스크롤) 조준이 시작되지 않고, 움직이는 도중에 가로채지도 않습니다.
    expect(pan.onStartShouldSetPanResponder(farFromBall, { dx: 0, dy: 0 })).toBe(false);
    expect(pan.onMoveShouldSetPanResponder).toBeUndefined();
    expect(pan.onStartShouldSetPanResponder(onBall, { dx: 0, dy: 0 })).toBe(true);
    const ringStyle = JSON.parse(container.querySelector('[data-testid="parkgolf-grab-ring"]')!.getAttribute('data-style')!);
    expect(ringStyle[0]).toMatchObject({ width: '40%', height: '40%' });
    expect(ringStyle[1]).toEqual({ left: '30%', top: '64%' });

    // 길게 당겼다가 공 쪽으로 되돌려 놓으면 취소되고 타수가 늘지 않습니다.
    await act(async () => { pan.onPanResponderGrant(onBall, { dx: 0, dy: 0 }); pan.onPanResponderMove(onBall, { dx: 0, dy: 60 }); });
    const powerGauge = container.querySelector('[data-testid="parkgolf-power-gauge"]')!;
    expect(powerGauge.textContent).toContain('힘');
    expect(powerGauge.previousElementSibling?.getAttribute('data-testid')).toBe('parkgolf-board');
    await act(async () => pan.onPanResponderMove(onBall, { dx: 0, dy: 4 }));
    expect(container.querySelector('[data-testid="parkgolf-power-gauge"]')!.textContent).toContain('놓으면 취소');
    await act(async () => pan.onPanResponderRelease(onBall, { dx: 0, dy: 4 }));
    expect(container.textContent).toContain('치기를 취소했어요');
    expect(saved('senior_club_golf_round_v1').strokes).toBe(0);

    // 아래로 40dp(보드 높이의 20%), 오른쪽으로 6dp(2%) 당기면 왼쪽 위로 굴러갑니다.
    await act(async () => { pan.onPanResponderGrant(onBall, { dx: 0, dy: 0 }); pan.onPanResponderMove(onBall, { dx: 6, dy: 40 }); });
    expect(container.querySelector('[data-testid="parkgolf-power-gauge"]')!.textContent).toMatch(/힘 \d+% · /);
    expect(container.querySelectorAll('[data-testid="parkgolf-aim-dot"]').length).toBeGreaterThan(2);
    expect(mocks.arcade.triggerHaptic).toHaveBeenCalledWith('light');
    await act(async () => pan.onPanResponderRelease(onBall, { dx: 6, dy: 40 }));
    const hole = PARK_GOLF_HOLES[0];
    const expected = rollParkGolfShot(hole, hole.tee, shotFromDrag({ x: 2, y: 20 })!);
    expect(expected.finalPos.x).toBeLessThan(hole.tee.x);
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ ballPos: expected.finalPos, strokes: 1 });
    expect(container.querySelector('[data-testid="parkgolf-power-gauge"]')).toBeNull();

    await press('btn-parkgolf-mode');
    expect(container.querySelector('[data-testid="btn-parkgolf-shoot"]')).not.toBeNull();
    expect(pan.onStartShouldSetPanResponder(onBall, { dx: 0, dy: 0 })).toBe(false);
  });

  it('taps in from close range with the weakest button and restarts a golf hole at the stroke limit', async () => {
    const hole = PARK_GOLF_HOLES[0];
    const round = { holeIndex: 0, strokes: 1, aimAngle: 0, powerStep: 1, holedBanner: null, lastShotNote: '계속' };
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify({ ...round, ballPos: { x: hole.cup.x + 3, y: hole.cup.y + 12 } }));
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledWith(expect.any(String), 2 - hole.par, expect.any(String));
    expect(container.textContent).toContain('첫 기록 2타');
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ strokes: 2, ballPos: { x: hole.cup.x, y: hole.cup.y } });

    // 파+7타째를 놓치면 끝없이 이어지지 않고 처음 자리에서 다시 시작합니다(보상 없음).
    await act(async () => root.unmount());
    root = createRoot(container);
    vi.clearAllMocks();
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify({ ...round, strokes: hole.par + 6, ballPos: { x: 50, y: 80 } }));
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ strokes: 0, ballPos: hole.tee, holedBanner: null });
    expect(container.textContent).toContain(`${hole.par + 7}타까지 쳤어요`);
    expect(mocks.arcade.recordParkGolfClear).not.toHaveBeenCalled();
  });

  it('preserves an alkkagi match on reselect and only changes an active match after confirmation', async () => {
    await render(screens.AlkkagiBoardScreen);
    expect(container.querySelectorAll('[data-testid^="alkkagi-stone-"]')).toHaveLength(10);
    const opponentStyle = JSON.parse(container.querySelector('[data-testid="alkkagi-opponent-18k"]')!.getAttribute('data-style')!);
    expect(opponentStyle[0].minHeight).toBeGreaterThanOrEqual(48);
    expect(opponentStyle[0].minWidth).toBeGreaterThanOrEqual(48);
    const stoneStyle = JSON.parse(container.querySelector('[data-testid="alkkagi-stone-p1"]')!.getAttribute('data-style')!);
    expect(stoneStyle[0].width).toBeGreaterThanOrEqual(48);
    expect(stoneStyle[0].height).toBeGreaterThanOrEqual(48);
    await press('btn-alkkagi-flick');
    const before = saved('senior_club_alkkagi_round_v1');
    await press('alkkagi-opponent-18k');
    expect(saved('senior_club_alkkagi_round_v1')).toEqual(before);
    await press('alkkagi-opponent-9k');
    expect(container.textContent).toContain('현재 대국의 진행이 사라집니다');
    await pressLabel('계속하기');
    expect(saved('senior_club_alkkagi_round_v1')).toEqual(before);
    await press('alkkagi-opponent-9k');
    await pressLabel('바꾸기');
    expect(saved('senior_club_alkkagi_round_v1').opponentIdx).toBe(1);
    expect(container.querySelectorAll('[data-testid^="alkkagi-stone-"]')).toHaveLength(10);
    await press('btn-alkkagi-switch-target');
    expect(container.textContent).toContain('목표 돌 ◎3 선택 중');
  });

  const alkkagiRound = (positions: Record<string, [number, number]>, extra: Record<string, unknown> = {}) => ({
    opponentIdx: 0, selectedPlayerId: 'p1', selectedTargetId: 'a1', powerMode: 'double', matchDoubleKnockouts: 0, bannerText: '계속',
    stones: createInitialAlkkagiStones().map((stone) => (positions[stone.id]
      ? { ...stone, x: positions[stone.id][0], y: positions[stone.id][1] } : { ...stone, alive: false })),
    ...extra,
  });
  const dragStone = async (from: [number, number], pull: [number, number]) => {
    const unit = (mocks.textLayout.width - 32) / 100;
    const start = { nativeEvent: { locationX: from[0] * unit, locationY: from[1] * unit } };
    expect(mocks.gesture.handlers!.onStartShouldSetPanResponder(start)).toBe(true);
    await act(async () => {
      mocks.gesture.handlers!.onPanResponderGrant(start);
      mocks.gesture.handlers!.onPanResponderMove(null, { dx: pull[0] * unit, dy: pull[1] * unit });
    });
  };

  it('plays a real button flick with the same physics, names knocked-out stones and announces 일석이조', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(4242);
    const round = alkkagiRound({ p1: [50, 44], a1: [50, 20], a2: [56, 14], a3: [12, 50] });
    // 버튼으로 튕기는 방향은 선택한 돌을 향하고, 상대 응수에만 난수를 씁니다.
    const shot = shotToward(round.stones[0], round.stones[5], 1);
    const expected = resolveAlkkagiTurn(round.stones, shot, 0, createSeededRandom(4242));
    expect([...expected.knockedOutByMe].sort()).toEqual(['a1', 'a2']);
    expect(expected.aiShooterId).toBe('a3');
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify(round));
    await render(screens.AlkkagiBoardScreen);
    expect(container.querySelector('[data-testid="alkkagi-aim-dot-0"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="alkkagi-aim-ghost"]')).not.toBeNull(); // 처음 부딪힐 자리
    expect(container.querySelector('[data-testid="alkkagi-aim-push-2"]')).not.toBeNull(); // 맞은 돌이 밀릴 방향
    expect(container.textContent).toContain('상대 백석 ◎1에 먼저 닿을 수 있어요.');
    await press('btn-alkkagi-flick');
    expect(container.textContent).toContain('상대 돌 ◎1, ◎2 장외');
    expect(container.textContent).toContain('18급 박 회원이 ◎3을 튕겼어요');
    expect(container.textContent).toContain('승리 보상 +50 CP');
    expect(container.textContent).not.toContain('500점');
    expect(saved('senior_club_alkkagi_round_v1')).toMatchObject({ stones: expected.stones, matchDoubleKnockouts: 1 });
    expect(mocks.arcade.recordAlkkagiWin).not.toHaveBeenCalled();
  });

  it('defaults to dragging without a screen reader and flicks the stone opposite to the pull', async () => {
    mocks.a11y.screenReader = false;
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify(alkkagiRound({ p1: [50, 60], a1: [50, 20] })));
    await render(screens.AlkkagiBoardScreen);
    expect(container.querySelector('[data-testid="btn-alkkagi-flick"]')).toBeNull();
    expect(container.querySelector('[data-testid="alkkagi-mode-drag"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(mocks.gesture.handlers!.onStartShouldSetPanResponder({ nativeEvent: { locationX: 20, locationY: 20 } })).toBe(false);
    const main = container.querySelector('main')!;
    expect(main.getAttribute('data-scroll-enabled')).toBe('true');
    await dragStone([52, 62], [0, 36]);
    expect(main.getAttribute('data-scroll-enabled')).toBe('false'); // 끄는 동안 화면이 같이 밀리지 않습니다
    const powerBadge = container.querySelector('[data-testid="alkkagi-drag-power"]')!;
    expect(powerBadge.textContent).toContain('힘 100% · 놓으면 튕겨요');
    expect(powerBadge.previousElementSibling?.getAttribute('data-testid')).toBe('alkkagi-board');
    expect(container.querySelector('[data-testid="alkkagi-aim-dot-2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="alkkagi-pull-handle"]')).not.toBeNull();
    await act(async () => mocks.gesture.handlers!.onPanResponderRelease());
    expect(main.getAttribute('data-scroll-enabled')).toBe('true');
    expect(mocks.arcade.recordAlkkagiWin).toHaveBeenCalledWith(0);
    expect(container.textContent).toContain('대국 승리!');
    expect(container.textContent).toContain('상대 돌 ◎1 장외');
    await press('btn-alkkagi-same-opponent');
    await press('alkkagi-mode-buttons');
    expect(container.querySelector('[data-testid="btn-alkkagi-flick"]')).not.toBeNull();
  });

  it('only grabs a stone itself and cancels when the pull is short or returned', async () => {
    mocks.a11y.screenReader = false;
    await render(screens.AlkkagiBoardScreen);
    const unit = (mocks.textLayout.width - 32) / 100;
    const startsAt = (x: number, y: number) => mocks.gesture.handlers!.onStartShouldSetPanResponder({ nativeEvent: { locationX: x * unit, locationY: y * unit } });
    expect(startsAt(50, 66)).toBe(false); // 내 돌 줄 바로 위 빈 판: 화면 넘기기를 막지 않습니다
    expect(startsAt(50, 90)).toBe(false); // 내 돌 줄 아래 빈 판
    expect(startsAt(50, 22)).toBe(false); // 상대 돌은 잡지 않습니다
    expect(startsAt(52, 80)).toBe(true);
    await dragStone([50, 78], [0, 30]);
    expect(container.querySelector('[data-testid="alkkagi-aim-dot-0"]')).not.toBeNull();
    await act(async () => mocks.gesture.handlers!.onPanResponderMove(null, { dx: 0, dy: 7 * unit })); // 제자리 쪽으로 되돌림
    expect(container.querySelector('[data-testid="alkkagi-drag-power"]')!.textContent).toBe('여기서 놓으면 취소 · 더 길게 당기면 튕겨요');
    expect(container.querySelector('[data-testid="alkkagi-aim-dot-0"]')).toBeNull();
    await act(async () => mocks.gesture.handlers!.onPanResponderRelease());
    expect(container.textContent).toContain('튕기기를 취소했어요');
    expect(saved('senior_club_alkkagi_round_v1').stones).toEqual(createInitialAlkkagiStones()); // 돌은 움직이지 않습니다
    expect(container.querySelector('[data-testid="alkkagi-drag-power"]')).toBeNull();
  });

  it('handles a defeat when my last stone leaves the board and offers a rematch', async () => {
    mocks.a11y.screenReader = false;
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify(alkkagiRound({ p1: [50, 90], a1: [50, 20] })));
    await render(screens.AlkkagiBoardScreen);
    await dragStone([50, 90], [0, -36]);
    await act(async () => mocks.gesture.handlers!.onPanResponderRelease());
    expect(container.textContent).toContain('아쉽게 졌어요');
    expect(container.textContent).toContain('내 돌 ★1도 장외');
    expect(mocks.arcade.recordAlkkagiWin).not.toHaveBeenCalled();
    expect(mocks.gesture.handlers!.onStartShouldSetPanResponder({ nativeEvent: { locationX: 180, locationY: 325 } })).toBe(false);
    await pressLabel('다시 대국하기');
    expect(container.querySelectorAll('[data-testid^="alkkagi-stone-"]')).toHaveLength(10);
    expect(saved('senior_club_alkkagi_round_v1').stones).toEqual(createInitialAlkkagiStones());
  });

  it('records a lost story match as a failed attempt', async () => {
    mocks.a11y.screenReader = false;
    mocks.values.set('senior_club_alkkagi_round_v1_story_chapter_2', JSON.stringify(
      alkkagiRound({ p1: [50, 90], a1: [50, 20] }, { opponentIdx: 1, storyAttemptId: 'story-try' })));
    await render(() => createElement<{ storyChapter?: string }>(screens.AlkkagiBoardScreen, { storyChapter: 'chapter_2' }));
    await dragStone([50, 90], [0, -36]);
    await act(async () => mocks.gesture.handlers!.onPanResponderRelease());
    expect(mocks.rpg.recordStoryResult).toHaveBeenCalledWith({ type: 'alkkagi', outcome: 'failure', chapterId: 'chapter_2', attemptId: 'story-try' });
    expect(mocks.arcade.recordAlkkagiWin).not.toHaveBeenCalled();
  });

  it('helps only the 일석이조 story trial: touching stones, a worded hint, and a clear weak-power warning', async () => {
    await render(() => createElement<{ storyChapter?: string }>(screens.AlkkagiBoardScreen, { storyChapter: 'chapter_5' }));
    expect(stoneLeft('a1')).toBe(stoneLeft('a2')); // 위아래로 붙어 있는 한 쌍
    const fifteenUnits = stoneLeft('p2') - stoneLeft('p1'); // ★1(x=20)과 ★2(x=35) 사이 = 판 단위 15
    expect(Math.abs(stoneTop('a1') - stoneTop('a2'))).toBeLessThanOrEqual(fifteenUnits);
    expect(container.querySelector('[data-testid="alkkagi-power-strong"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="alkkagi-double-hint"]')!.textContent).toContain('일석이조 각');
    expect(container.textContent).toContain('일석이조 각이에요!');
    await press('alkkagi-power-precision');
    expect(container.querySelector('[data-testid="alkkagi-double-hint"]')).toBeNull();
    expect(container.textContent).toContain('살살은 상대 돌을 판 밖으로 밀어내기엔 약해요');
    expect(container.textContent).toContain('힘 60% · 상대 돌을 밀어내기엔 약해요');
  });

  it('keeps free play and the win-only 2막 trial on the usual layout without the hint', async () => {
    await render(() => createElement<{ storyChapter?: string }>(screens.AlkkagiBoardScreen, { storyChapter: 'chapter_2' }));
    expect(stoneLeft('a1')).not.toBe(stoneLeft('a2'));
    expect(container.textContent).not.toContain('일석이조 각');
  });

  it('saves the result at once but reveals it only after the stones stop rolling', async () => {
    mocks.animation.reduceMotion = false;
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify(alkkagiRound({ p1: [50, 60], a1: [50, 20] })));
    await render(screens.AlkkagiBoardScreen);
    await press('btn-alkkagi-flick');
    expect(saved('senior_club_alkkagi_round_v1').stones.find((stone: { id: string }) => stone.id === 'a1').alive).toBe(false);
    expect(container.textContent).toContain('돌이 굴러갑니다…');
    expect(container.textContent).toContain('남은 알 1개');
    expect(container.textContent).not.toContain('대국 승리!');
    await press('btn-alkkagi-flick'); // 굴러가는 동안에는 다시 튕길 수 없습니다
    expect(mocks.arcade.recordAlkkagiWin).toHaveBeenCalledOnce();
    await act(async () => mocks.animation.finish!({ finished: true }));
    expect(container.textContent).toContain('대국 승리!');
    expect(container.textContent).toContain('남은 알 0개');
    expect(mocks.arcade.recordAlkkagiWin).toHaveBeenCalledOnce();
  });

  it('clears stale selection for hints and draws the actual path while preserving selectable states', async () => {
    await render(screens.SacheonseongTileScreen);
    const tileStyle = JSON.parse(container.querySelector('[data-testid="sacheonseong-tile-0-0"]')!.getAttribute('data-style')!);
    const resolvedStyle = Object.assign({}, ...tileStyle);
    expect(resolvedStyle.width).toBeGreaterThanOrEqual(48);
    expect(resolvedStyle.height ?? resolvedStyle.minHeight).toBeGreaterThanOrEqual(48);
    await press('sacheonseong-tile-0-2');
    expect(container.querySelector('[data-testid="sacheonseong-tile-0-2"]')?.getAttribute('aria-pressed')).toBe('true');
    await press('btn-sacheonseong-hint');
    const pairResult = container.querySelector('[data-testid="sacheonseong-pair-result"]');
    expect(pairResult?.getAttribute('aria-live')).toBe('none');
    expect(pairResult?.textContent).toContain('1행 1열과 1행 2열');
    expect(container.textContent?.match(/1행 1열과 1행 2열/g)).toHaveLength(1);
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="sacheonseong-tile-0-2"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('[data-testid="sacheonseong-tile-0-0"]')?.getAttribute('aria-label')).toContain('힌트');
    expect(container.querySelector('[data-testid="sacheonseong-path-segment-0"]')).not.toBeNull();
    await press('sacheonseong-tile-0-0');
    expect(container.querySelector('[data-testid="sacheonseong-tile-0-0"]')?.getAttribute('aria-pressed')).toBe('true');
    await press('sacheonseong-tile-0-1');
    expect(container.querySelector('[data-testid="sacheonseong-tile-0-0"]')).toBeNull();
    expect(container.querySelector('[data-testid="sacheonseong-path-segment-0"]')).not.toBeNull();
    expect(saved('senior_club_tile_round_v1').board[0][0].motifId).toBeNull();
  });

  it('announces the same hint once per press without moving TalkBack focus', async () => {
    await render(screens.SacheonseongTileScreen);
    await press('btn-sacheonseong-hint');
    await press('btn-sacheonseong-hint');
    const result = container.querySelector('[data-testid="sacheonseong-pair-result"]');
    const hint = result?.textContent;
    expect(hint).toContain('1행 1열과 1행 2열');
    expect(mocks.a11y.announce.mock.calls).toEqual([[hint], [hint]]);
    expect(result?.getAttribute('aria-live')).toBe('none');
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();
  });

  it('focuses the next surviving tile once and gives it the visible pair result', async () => {
    vi.useFakeTimers();
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-0');
    await press('sacheonseong-tile-0-1');
    const following = container.querySelector('[data-testid="sacheonseong-tile-0-2"]');
    expect(following?.getAttribute('aria-label')).toContain('짝을 맞췄어요');
    await flushFocus();
    expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(following, 'focus');
    await press('sacheonseong-tile-0-2');
    expect(following?.getAttribute('aria-label')).not.toContain('짝을 맞췄어요');
  });

  describe.each(['measured', 'missing', 'failed'] as const)('Sacheonseong match focus with %s primary', (primaryLayout) => {
    beforeEach(() => {
      vi.useFakeTimers();
      Object.assign(mocks.a11y, { primaryLayout, primaryTop: 620 });
      mocks.a11y.viewport.top = 520;
    });

    it.each([
      { width: 360, fontScale: 1, large: false },
      { width: 360, fontScale: 1.5, large: true },
    ])('shows the first match result and offers the next tile at font scale $fontScale', async (layout) => {
      Object.assign(mocks.textLayout, layout);
      mocks.a11y.primary = 'tile';
      await render(screens.SacheonseongTileScreen);
      await press('sacheonseong-tile-0-0');
      await press('sacheonseong-tile-0-1');
      await flushFocus();

      const next = container.querySelector('[data-testid="sacheonseong-tile-0-2"]');
      const result = container.querySelector('[data-testid="sacheonseong-pair-result"]')?.parentElement;
      const target = primaryLayout === 'measured' ? next : result;
      const label = target?.getAttribute('aria-label');
      expect(label).toContain('짝을 맞췄어요');
      expect(label).toContain('1번 연속');
      expect(label).toContain('남은 패 22장');
      expect(next?.getAttribute('aria-label')).toContain('홍매화 패 (梅), 1행 3열');
      if (primaryLayout === 'measured') {
        expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
        expect(result?.getAttribute('aria-label')).toBeNull();
      } else {
        expect(mocks.a11y.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 268, animated: false });
        expect(mocks.a11y.scrollTo.mock.invocationCallOrder[0]).toBeLessThan(mocks.a11y.sendFocus.mock.invocationCallOrder[0]);
        expect(label).toContain('다음 패');
        expect(next?.getAttribute('aria-label')).not.toContain('짝을 맞췄어요');
      }
      expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(target, 'focus');
      expect(mocks.a11y.announce).not.toHaveBeenCalled();
      expect(mocks.a11y.horizontalScrollTo).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid="sacheonseong-match-path"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="sacheonseong-match-end-0-0"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="sacheonseong-match-end-0-1"]')).not.toBeNull();
      const round = saved(tileRoundKey);
      expect(round.combo).toBe(1);
      expect(round.board.flat().filter((cell: { motifId: string | null }) => cell.motifId)).toHaveLength(22);
      expect(mocks.arcade.recordSacheonseongClear).not.toHaveBeenCalled();
      await press('sacheonseong-tile-0-2');
      expect(next?.getAttribute('aria-pressed')).toBe('true');
      await act(async () => vi.advanceTimersByTimeAsync(950));
      expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(1);
    });

    it('reaches the real stage 2 dead end, restores it silently and can shuffle', async () => {
      mocks.a11y.primary = 'shuffle';
      Object.assign(mocks.textLayout, { width: 360, fontScale: 1.5, large: true });
      await reachNoPairBoard();
      await flushFocus();

      const board = saved(tileRoundKey).board;
      const shuffle = container.querySelector('[data-testid="btn-sacheonseong-shuffle"]');
      const result = container.querySelector('[data-testid="sacheonseong-pair-result"]')?.parentElement;
      const target = primaryLayout === 'measured' ? shuffle : result;
      const label = target?.getAttribute('aria-label');
      expect(label).toContain('남은 패 8장');
      expect(label).toContain('이어질 짝이 없어요');
      expect(label).toContain('패 다시 섞기');
      if (primaryLayout === 'measured') {
        expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
      } else {
        expect(shuffle?.getAttribute('aria-label')).toBe('패 다시 섞기');
        expect(mocks.a11y.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 268, animated: false });
        expect(mocks.a11y.scrollTo.mock.invocationCallOrder[0]).toBeLessThan(mocks.a11y.sendFocus.mock.invocationCallOrder[0]);
      }
      expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(target, 'focus');
      expect(mocks.a11y.announce).not.toHaveBeenCalled();
      expect(findFirstSacheonseongHint(board)).toBeNull();
      await act(async () => root.render(null));
      await render(screens.SacheonseongTileScreen);
      await flushFocus();
      expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[data-testid="btn-sacheonseong-shuffle"]')?.getAttribute('aria-label')).toBe('패 다시 섞기');
      await press('btn-sacheonseong-shuffle');
      const shuffled = saved(tileRoundKey);
      expect(shuffled.combo).toBe(8);
      expect(shuffled.maxCombo).toBe(8);
      expect(shuffled.statusMessage).not.toContain('짝을 맞췄어요');
      const motifs = (cells: typeof board) => cells.flat().map((cell: { motifId: string | null }) => cell.motifId).sort();
      expect(motifs(shuffled.board)).toEqual(motifs(board));
      expect(findFirstSacheonseongHint(shuffled.board)).not.toBeNull();
      expect(mocks.arcade.recordSacheonseongClear).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid="sacheonseong-match-path"]')).toBeNull();
    });

    it.each([
      [undefined, '제2국 시작하기'],
      ['chapter_3', '이야기 도전 다시 하기'],
    ])('exposes one completion summary and the next action in chapter %s', async (chapter, nextAction) => {
      mocks.a11y.primary = 'complete';
      Object.assign(mocks.textLayout, { width: 360, fontScale: 1.5, large: true });
      await matchLastSacheonseongPair(chapter, 3);

      const exposed = (selector: string) => [...container.querySelectorAll(selector)]
        .filter((node) => !node.closest('[aria-hidden="true"]'));
      const summaries = exposed('[aria-label*="제1국 모든 전통 패 제거 완료"]');
      expect(summaries).toHaveLength(1);
      expect(exposed('[aria-label^="사천성 패판"]')).toHaveLength(0);
      const [summary] = summaries;
      expect(summary?.getAttribute('aria-label')).toContain('별 3개');
      if (chapter) expect(summary?.getAttribute('aria-label')).toContain('이야기 목표를 마쳤습니다');
      if (primaryLayout === 'measured') {
        expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
      } else {
        expect(summary?.getAttribute('aria-label')).toContain(nextAction);
        expect(mocks.a11y.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 268, animated: false });
        expect(mocks.a11y.scrollTo.mock.invocationCallOrder[0]).toBeLessThan(mocks.a11y.sendFocus.mock.invocationCallOrder[0]);
      }
      expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(summary, 'focus');
      expect(mocks.a11y.announce).not.toHaveBeenCalled();
      expect(mocks.arcade.recordSacheonseongClear).toHaveBeenCalledExactlyOnceWith(12);
      expect(mocks.rpg.recordStoryResult).toHaveBeenCalledTimes(chapter ? 1 : 0);
      await press('btn-sacheonseong-next');
      const round = saved(chapter ? `${tileRoundKey}_story_${chapter}` : tileRoundKey);
      expect(round).toMatchObject({ stageNum: chapter ? 1 : 2, combo: 0, maxCombo: 0 });
      expect(container.querySelectorAll('[data-testid^="sacheonseong-tile-"]')).toHaveLength(24);
      await flushFocus();
      expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(1);
    });
  });

  it.each([false, true])('waits for the scroll container and result layout (cancelled %s)', async (cancelled) => {
    vi.useFakeTimers();
    Object.assign(mocks.a11y, { primary: 'tile', primaryLayout: 'missing' });
    Object.assign(mocks.a11y.viewport, { top: 520, height: 0, innerReady: false, resultReady: false });
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-0');
    await press('sacheonseong-tile-0-1');
    await flushFocus();
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();

    Object.assign(mocks.a11y.viewport, { innerReady: true, height: 520 });
    await act(async () => mocks.a11y.screenLayout?.({ nativeEvent: { layout: { width: 360, height: 520 } } }));
    await flushFocus();
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();
    if (cancelled) await press('sacheonseong-tile-0-2');
    mocks.a11y.viewport.resultReady = true;
    await act(async () => mocks.a11y.resultLayout?.({ nativeEvent: { layout: { width: 328, height: 100 } } }));
    await flushFocus();
    expect(mocks.a11y.scrollTo).toHaveBeenCalledTimes(cancelled ? 0 : 1);
    expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(cancelled ? 0 : 1);
  });

  it.each([true, false])('preserves a visible result and only scrolls for a measured tile with reader %s', async (screenReader) => {
    vi.useFakeTimers();
    Object.assign(mocks.textLayout, { width: 320, large: true });
    Object.assign(mocks.a11y, { screenReader, primary: 'tile', primaryTop: 20, horizontalOffset: 72 });
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-4');
    await press('sacheonseong-tile-0-5');
    await flushFocus();
    expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(screenReader ? 1 : 0);
    expect(mocks.a11y.horizontalScrollTo).toHaveBeenCalledTimes(screenReader ? 1 : 0);
    expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
    if (screenReader) {
      expect(mocks.a11y.horizontalScrollTo).toHaveBeenCalledWith({ x: expect.any(Number), animated: false });
      expect(mocks.a11y.horizontalScrollTo.mock.invocationCallOrder[0]).toBeLessThan(mocks.a11y.sendFocus.mock.invocationCallOrder[0]);
    }
    await act(async () => vi.advanceTimersByTimeAsync(950));
    expect(container.querySelector('[data-testid="sacheonseong-match-path"]')).toBeNull();
    expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(screenReader ? 1 : 0);
  });

  it.each([
    ['first tile fully visible', 1, 20, '0-4', '0-5', '1-0', false],
    ['last tile clipped by two dp', 2, 12, '0-1', '0-4', '0-5', true],
    ['last tile visibly clipped control', 2, 0, '0-1', '0-4', '0-5', true],
    ['last tile fully visible control', 2, 16, '0-1', '0-4', '0-5', false],
  ] as const)('accounts for the board border before focusing the next tile: %s', async (_name, stageNum, horizontalOffset, first, second, next, needsScroll) => {
    vi.useFakeTimers();
    Object.assign(mocks.textLayout, { width: 360, fontScale: 1.5, large: true });
    Object.assign(mocks.a11y, { primary: 'tile', primaryTop: 20, horizontalOffset });
    if (stageNum === 2) {
      mocks.values.set(tileRoundKey, JSON.stringify({
        stageNum, board: createSacheonseongDeal(2).board, combo: 0, maxCombo: 0, statusMessage: '2국',
      }));
    }
    await render(screens.SacheonseongTileScreen);
    await press(`sacheonseong-tile-${first}`);
    await press(`sacheonseong-tile-${second}`);
    await flushFocus();
    const target = container.querySelector(`[data-testid="sacheonseong-tile-${next}"]`);
    expect(target?.getAttribute('aria-label')).toContain('짝을 맞췄어요');
    expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(target, 'focus');
    if (needsScroll) {
      expect(mocks.a11y.horizontalScrollTo).toHaveBeenCalledExactlyOnceWith({ x: expect.any(Number), animated: false });
      expect(mocks.a11y.horizontalScrollTo.mock.invocationCallOrder[0]).toBeLessThan(mocks.a11y.sendFocus.mock.invocationCallOrder[0]);
    } else {
      expect(mocks.a11y.horizontalScrollTo).not.toHaveBeenCalled();
    }
  });

  it('keeps the viewport when the fallback is already visible', async () => {
    vi.useFakeTimers();
    Object.assign(mocks.a11y, { primary: 'tile', primaryLayout: 'failed' });
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-0');
    await press('sacheonseong-tile-0-1');
    await flushFocus();
    expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(
      container.querySelector('[data-testid="sacheonseong-pair-result"]')?.parentElement, 'focus',
    );
    expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
  });

  it.each(['tile', 'hint', 'shuffle', 'leave', 'disable', 'unmount'])('ignores a late layout callback after %s', async (action) => {
    vi.useFakeTimers();
    Object.assign(mocks.a11y, { primary: 'tile', primaryLayout: 'delayed' });
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-0');
    await press('sacheonseong-tile-0-1');
    await flushFocus();
    const late = mocks.a11y.deferredMeasurement;
    expect(late).not.toBeNull();

    if (action === 'tile') await press('sacheonseong-tile-0-2');
    if (action === 'hint') await press('btn-sacheonseong-hint');
    if (action === 'shuffle') await press('btn-sacheonseong-shuffle');
    if (action === 'leave') {
      mocks.a11y.active = false;
      await render(screens.SacheonseongTileScreen);
    }
    if (action === 'disable') await act(async () => mocks.a11y.listener?.(false));
    if (action === 'unmount') await act(async () => root.render(null));
    await act(async () => late?.());
    await flushFocus();
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();
    expect(mocks.a11y.scrollTo).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, '제2국 시작하기'],
    ['chapter_3', '이야기 도전 다시 하기'],
  ])('focuses the completion card once and keeps the next action for chapter %s', async (chapter, nextAction) => {
    vi.useFakeTimers();
    mocks.a11y.primary = 'complete';
    await matchLastSacheonseongPair(chapter);

    const result = container.querySelector('[data-testid="sacheonseong-pair-result"]');
    const next = container.querySelector('[data-testid="btn-sacheonseong-next"]');
    expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(1);
    const [target, event] = mocks.a11y.sendFocus.mock.calls[0];
    expect(event).toBe('focus');
    expect(target.getAttribute('aria-label')).toContain('제1국 모든 전통 패 제거 완료! (+290 CP · 인장 +1)');
    expect(target.getAttribute('aria-label')).toContain('별 3개');
    if (chapter) expect(target.getAttribute('aria-label')).toContain('이야기 목표를 마쳤습니다');
    expect(target.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(next?.textContent).toContain(nextAction);
    expect(target.nextElementSibling?.contains(next)).toBe(true);
    expect(result?.getAttribute('aria-live')).toBe('none');
    expect(mocks.a11y.announce).not.toHaveBeenCalled();
    expect(mocks.arcade.recordSacheonseongClear).toHaveBeenCalledExactlyOnceWith(12);
  });

  it.each([
    [undefined, '제2국 시작하기'],
    ['chapter_3', '이야기 도전 다시 하기'],
  ])('conveys completion and the next action once when card measurement fails for chapter %s', async (chapter, nextAction) => {
    vi.useFakeTimers();
    Object.assign(mocks.a11y, { primary: 'complete', primaryLayout: 'failed' });
    await matchLastSacheonseongPair(chapter);

    const result = container.querySelector('[data-testid="sacheonseong-pair-result"]');
    expect(result?.textContent).toBe('남은 패 0장');
    expect(result?.getAttribute('aria-live')).toBe('none');
    const target = result?.parentElement;
    expect(mocks.a11y.sendFocus).toHaveBeenCalledExactlyOnceWith(target, 'focus');
    expect(target?.getAttribute('aria-label')).toContain('제1국 모든 전통 패 제거 완료! (+290 CP · 인장 +1)');
    expect(target?.getAttribute('aria-label')).toContain('별 3개');
    expect(target?.getAttribute('aria-label')).toContain(nextAction);
    if (chapter) expect(target?.getAttribute('aria-label')).toContain('이야기 목표를 마쳤습니다');
    expect(mocks.a11y.announce).not.toHaveBeenCalled();
    expect(mocks.arcade.recordSacheonseongClear).toHaveBeenCalledExactlyOnceWith(12);

    await press('btn-sacheonseong-next');
    expect(target?.getAttribute('aria-label')).toBeNull();
    expect(result?.getAttribute('aria-live')).toBe('polite');
    expect(mocks.a11y.sendFocus).toHaveBeenCalledTimes(1);
  });

  it('starts and saves a new varied stage after a completed round', async () => {
    const empty = createSacheonseongBoard().map((row) => row.map((cell) => ({ ...cell, motifId: null })));
    mocks.values.set('senior_club_tile_round_v1', JSON.stringify({
      stageNum: 1, board: empty, combo: 12, maxCombo: 12, statusMessage: '완료',
    }));
    await render(screens.SacheonseongTileScreen);
    await press('btn-sacheonseong-next');
    const round = saved('senior_club_tile_round_v1');
    expect(round.stageNum).toBe(2);
    expect(round.board.flat().filter((cell: { motifId: string | null }) => cell.motifId)).toHaveLength(24);
    expect(round.board.map((row: { motifId: string }[]) => row.map((cell) => cell.motifId))).not.toEqual(
      createSacheonseongBoard().map((row) => row.map((cell) => cell.motifId)),
    );
    await press('btn-sacheonseong-hint');
    expect(container.querySelector('[data-testid="sacheonseong-path-segment-0"]')).not.toBeNull();
  });

  it.each([
    { stageNum: 2, replay: 'btn-sacheonseong-replay-stage' },
    { stageNum: MAX_SACHEONSEONG_STAGE, replay: 'btn-sacheonseong-next' },
  ])('replays stage $stageNum from a restored result without rewarding it again', async ({ stageNum, replay }) => {
    const deal = createSacheonseongDeal(stageNum).board;
    const empty = deal.map((row) => row.map((cell) => ({ ...cell, motifId: null })));
    mocks.values.set(tileRoundKey, JSON.stringify({ stageNum, board: empty, combo: 12, maxCombo: 12, statusMessage: '완료' }));

    await render(screens.SacheonseongTileScreen);
    expect(container.querySelector(`[data-testid="${replay}"]`)?.textContent).toBe(`제${stageNum}국 다시 하기`);
    await press(replay);

    expect(saved(tileRoundKey)).toMatchObject({ stageNum, board: deal, combo: 0, maxCombo: 0 });
    expect(mocks.arcade.recordSacheonseongClear).not.toHaveBeenCalled();
  });

  it('shows the shuffle icon and button text when reopening a saved board', async () => {
    const board = createSacheonseongBoard().map((row) => row.map((cell) =>
      cell.row === 0 && cell.col < 2 ? { ...cell, motifId: null } : cell,
    ));
    const remainingMotifs = board.flat().flatMap((cell) => cell.motifId ? [cell.motifId] : []).sort();
    mocks.values.set('senior_club_tile_round_v1', JSON.stringify({
      stageNum: 1, board, combo: 1, maxCombo: 1, statusMessage: '짝맞춤 성공!',
    }));
    await render(screens.SacheonseongTileScreen);
    const shuffle = container.querySelector<HTMLButtonElement>('[data-testid="btn-sacheonseong-shuffle"]');
    expect(shuffle?.textContent).toBe('패 다시 섞기');
    expect(shuffle?.dataset.hasIcon).toBe('true');
    await press('btn-sacheonseong-shuffle');
    const round = saved('senior_club_tile_round_v1');
    const shuffledBoard = round.board as typeof board;
    expect(shuffledBoard).not.toEqual(board);
    expect(shuffledBoard[0].slice(0, 2)).toEqual(board[0].slice(0, 2));
    expect(shuffledBoard.flat().flatMap((cell) => cell.motifId ? [cell.motifId] : []).sort()).toEqual(remainingMotifs);
    expect(round).toMatchObject({ stageNum: 1, combo: 1, maxCombo: 1 });
    expect(mocks.arcade.recordSacheonseongClear).not.toHaveBeenCalled();
  });

  it('keeps the shuffle action available when a restored board still has no pair after shuffling', async () => {
    const board = createSacheonseongBoard().map((row) => row.map((cell) => ({
      ...cell, motifId: cell.row === 0 && cell.col === 0 ? 'crane' : cell.row === 0 && cell.col === 1 ? 'plum' : null,
    })));
    mocks.values.set(tileRoundKey, JSON.stringify({ stageNum: 2, board, combo: 0, maxCombo: 3, statusMessage: '이전 대국' }));
    await render(screens.SacheonseongTileScreen);
    await press('btn-sacheonseong-shuffle');
    expect(container.querySelector('[data-testid="sacheonseong-pair-result"]')?.textContent).toContain('이어질 짝이 없어요');
    const round = saved(tileRoundKey);
    expect(findFirstSacheonseongHint(round.board)).toBeNull();
    expect(round).toMatchObject({ stageNum: 2, board, maxCombo: 3 });
    expect(mocks.a11y.sendFocus).not.toHaveBeenCalled();
  });

  it('explains whether a pair has different motifs or a blocked path', async () => {
    const board = createSacheonseongBoard().map((row) => row.map((cell) => ({ ...cell, motifId: 'plum' })));
    board[1][2].motifId = 'crane';
    board[2][3].motifId = 'crane';
    mocks.values.set('senior_club_tile_round_v1', JSON.stringify({
      stageNum: 1, board, combo: 0, maxCombo: 0, statusMessage: '시작',
    }));
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-1-2');
    await press('sacheonseong-tile-1-1');
    expect(container.textContent).toContain('문양이 달라요');
    await press('sacheonseong-tile-1-2');
    await press('sacheonseong-tile-2-3');
    expect(container.textContent).toContain('길이 막혀 있어요');
    expect(container.querySelector('[data-testid="sacheonseong-tile-2-3"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a save failure and retries without pretending the round was stored', async () => {
    const droppedWrites = vi.spyOn(mocks.storage, 'setString').mockImplementation(() => {});
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(mocks.values.has('senior_club_golf_round_v1')).toBe(false);
    expect(container.textContent).toContain('라운드를 저장하지 못했습니다');
    droppedWrites.mockRestore();
    await pressLabel('다시 저장');
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
    expect(container.querySelector('[data-testid="round-save-warning"]')).toBeNull();
  });

  it('protects an unreadable existing round from automatic overwrite', async () => {
    mocks.values.set('senior_club_golf_round_v1', '{broken');
    await render(screens.ParkGolfArcadeScreen);
    expect(container.textContent).toContain('기존 라운드 기록을 읽을 수 없어 덮어쓰지 않았습니다');
    await press('btn-parkgolf-shoot');
    expect(mocks.values.get('senior_club_golf_round_v1')).toBe('{broken');
  });

  it('does not turn a nearby but missing shot into an invisible automatic hole-in', async () => {
    const round = { holeIndex: 0, ballPos: { x: 75, y: 45 }, strokes: 1, aimAngle: 0, powerStep: 2, holedBanner: null, lastShotNote: '계속' };
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify(round));
    const preview = rollParkGolfShot(PARK_GOLF_HOLES[0], round.ballPos, buttonShot(PARK_GOLF_HOLES[0], round.ballPos, 0, 2));
    expect(preview.holed).toBe(false);
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-shoot');
    expect(saved('senior_club_golf_round_v1')).toMatchObject({ ballPos: preview.finalPos, holedBanner: null, strokes: 2 });
    expect(mocks.arcade.recordParkGolfClear).not.toHaveBeenCalled();
  });

  it('opens an already settled legacy free golf round without paying it again', async () => {
    const hole = PARK_GOLF_HOLES[0];
    const round = {
      holeIndex: 0, ballPos: hole.cup, strokes: 2,
      aimAngle: 0, powerStep: 2, holedBanner: '기존 홀인 결과', lastShotNote: '홀인',
    };
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify(round));
    await render(screens.ParkGolfArcadeScreen);
    expect(container.textContent).toContain('기존 홀인 결과');
    const effect = container.querySelector('[data-testid="parkgolf-hole-in-effect"]')!;
    expect(JSON.parse(effect.getAttribute('data-style')!)[1]).toEqual({ left: `${hole.cup.x}%`, top: `${hole.cup.y}%` });
    expect(container.querySelector('[data-testid="parkgolf-ball"]')).toBeNull();
    expect(saved('senior_club_golf_round_v1')).toEqual(round);
    expect(mocks.arcade.recordParkGolfClear).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="btn-parkgolf-replay-hole"]')).not.toBeNull();
  });

  it('lets a player replay the completed golf hole without selecting a different hole', async () => {
    const hole = PARK_GOLF_HOLES[0];
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify({
      holeIndex: 0, ballPos: { x: hole.cup.x, y: hole.cup.y }, strokes: 2,
      aimAngle: 0, powerStep: 2, holedBanner: null, lastShotNote: '계속',
    }));
    await render(screens.ParkGolfArcadeScreen);
    expect(container.textContent).toContain('홀컵 골인 완료! (2타)');
    expect(mocks.arcade.recordParkGolfClear).not.toHaveBeenCalled();
    expect(mocks.arcade.settleFreeParkGolf).not.toHaveBeenCalled();
    expect(mocks.rpg.recordStoryResult).not.toHaveBeenCalled();
    await press('btn-parkgolf-replay-hole');
    expect(saved('senior_club_golf_round_v1')).toMatchObject({
      holeIndex: 0, ballPos: hole.tee, strokes: 0, holedBanner: null,
    });
  });

  it('records a winning shot only once when taps arrive before the screen updates', async () => {
    const hole = PARK_GOLF_HOLES[0];
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify({
      holeIndex: 0, ballPos: { x: hole.cup.x + 3, y: hole.cup.y + 12 }, strokes: 1,
      aimAngle: 0, powerStep: 1, holedBanner: null, lastShotNote: '계속',
    }));
    await render(screens.ParkGolfArcadeScreen);
    const button = container.querySelector<HTMLButtonElement>('[data-testid="btn-parkgolf-shoot"]')!;
    await act(async () => { button.click(); button.click(); });
    expect(mocks.arcade.settleFreeParkGolf).toHaveBeenCalledOnce();
    expect(mocks.rpg.settleFreeParkGolfRpg).toHaveBeenCalledOnce();
    expect(saved('senior_club_golf_round_v1').strokes).toBe(2);
    await press('btn-parkgolf-replay-hole');
    await press('btn-parkgolf-shoot');
    expect(saved('senior_club_golf_round_v1').strokes).toBe(1);
    expect(container.textContent).toContain('내 최고 기록 2타');
  });

  it('restores each chosen input separately in free play and story play', async () => {
    mocks.golf.screenReader = false;
    await render(screens.ParkGolfArcadeScreen);
    await press('btn-parkgolf-mode');
    await render(screens.AlkkagiBoardScreen);
    expect(container.querySelector('[data-testid="btn-alkkagi-flick"]')).toBeNull();
    await press('alkkagi-mode-buttons');
    await render(() => createElement<{ storyChapter?: string }>(screens.ParkGolfArcadeScreen, { storyChapter: 'chapter_1' }));
    expect(container.querySelector('[data-testid="btn-parkgolf-shoot"]')).not.toBeNull();
    await press('btn-parkgolf-mode');
    await render(() => createElement<{ storyChapter?: string }>(screens.AlkkagiBoardScreen, { storyChapter: 'chapter_5' }));
    expect(container.querySelector('[data-testid="btn-alkkagi-flick"]')).not.toBeNull();
    await press('alkkagi-mode-drag');
    await render(screens.ParkGolfArcadeScreen);
    expect(container.querySelector('[data-testid="btn-parkgolf-shoot"]')).toBeNull();
    await render(screens.AlkkagiBoardScreen);
    expect(container.querySelector('[data-testid="btn-alkkagi-flick"]')).toBeNull();
  });

  it('keeps a story golf attempt separate, restores it and counts only confirmed distinct attempts', async () => {
    const free = { holeIndex: 0, ballPos: { x: 50, y: 80 }, strokes: 2, aimAngle: 0, powerStep: 2, holedBanner: null, lastShotNote: '일반 대국' };
    mocks.values.set('senior_club_golf_round_v1', JSON.stringify(free));
    const game = () => createElement<{ storyChapter?: string }>(screens.ParkGolfArcadeScreen, { storyChapter: 'chapter_1' });
    await render(game);
    expect(container.textContent).toContain('이야기 도전 · 박 캡틴');
    await press('btn-parkgolf-shoot');
    const key = 'senior_club_golf_round_v1_story_chapter_1';
    const first = saved(key).storyAttemptId;
    expect(first).toMatch(/^attempt-/);
    expect(saved('senior_club_golf_round_v1')).toEqual(free);
    await render(() => createElement('div'));
    await render(game);
    expect(saved(key).storyAttemptId).toBe(first);
    await pressLabel('이번 시도 그만두기');
    await pressLabel('도전 계속하기');
    expect(mocks.rpg.recordStoryResult).not.toHaveBeenCalled();
    await pressLabel('이번 시도 그만두기');
    await pressLabel('시도 그만두기');
    expect(mocks.rpg.recordStoryResult).toHaveBeenCalledWith({
      type: 'parkgolf', hole: 1, outcome: 'failure', chapterId: 'chapter_1', attemptId: first,
    });
    expect(saved(key).storyAttemptId).not.toBe(first);
    expect(saved('senior_club_golf_round_v1')).toEqual(free);
  });

  it('records the final story golf hole with its restored attempt identity', async () => {
    const hole = PARK_GOLF_HOLES[2];
    mocks.values.set('senior_club_golf_round_v1_story_chapter_6', JSON.stringify({
      holeIndex: 2, ballPos: { x: hole.cup.x, y: hole.cup.y }, strokes: 2,
      aimAngle: 0, powerStep: 2, holedBanner: null, lastShotNote: '계속', storyAttemptId: 'restored-attempt',
    }));
    await render(() => createElement<{ storyChapter?: string }>(screens.ParkGolfArcadeScreen, { storyChapter: 'chapter_6' }));
    await press('btn-parkgolf-shoot');
    expect(mocks.rpg.recordStoryResult).toHaveBeenCalledWith(expect.objectContaining({
      type: 'parkgolf', hole: 3, chapterId: 'chapter_6', attemptId: 'restored-attempt',
    }));
    expect(mocks.rpg.recordGameWithNpc).toHaveBeenCalledWith('chief');
    expect(container.querySelector('[data-testid="btn-parkgolf-next-hole"]')).toBeNull();
  });

  it('breaks a tile streak when the selected tiles cannot be connected', async () => {
    await render(screens.SacheonseongTileScreen);
    await press('sacheonseong-tile-0-0');
    await press('sacheonseong-tile-0-1');
    expect(saved('senior_club_tile_round_v1').combo).toBe(1);
    await press('sacheonseong-tile-0-2');
    await press('sacheonseong-tile-0-4');
    expect(saved('senior_club_tile_round_v1').combo).toBe(0);
    expect(saved('senior_club_tile_round_v1').maxCombo).toBe(1);
  });

  it.each([
    ['alkkagi', 'chapter_2', 'AlkkagiBoardScreen'],
    ['sacheonseong', 'chapter_3', 'SacheonseongTileScreen'],
  ] as const)('records an explicitly abandoned %s story attempt without a win', async (type, chapterId, screen) => {
    await render(() => createElement<{ storyChapter?: string }>(screens[screen], { storyChapter: chapterId }));
    await pressLabel('이번 시도 그만두기');
    await pressLabel('시도 그만두기');
    expect(mocks.rpg.recordStoryResult).toHaveBeenCalledWith(expect.objectContaining({ type, outcome: 'failure', chapterId, attemptId: expect.any(String) }));
    expect(mocks.arcade.recordAlkkagiWin).not.toHaveBeenCalled();
    expect(mocks.arcade.recordSacheonseongClear).not.toHaveBeenCalled();
  });

  it('lets a player replay the same opponent after a completed alkkagi match', async () => {
    const stones = createInitialAlkkagiStones().map((stone) =>
      stone.owner === 'ai' && stone.id !== 'a1' ? { ...stone, alive: false } : stone,
    );
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify({
      opponentIdx: 0, stones, selectedPlayerId: 'p1', selectedTargetId: 'a1',
      powerMode: 'double', matchDoubleKnockouts: 0, bannerText: '계속',
    }));
    await render(screens.AlkkagiBoardScreen);
    await press('btn-alkkagi-flick');
    expect(mocks.arcade.recordAlkkagiWin).toHaveBeenCalledOnce();
    await press('btn-alkkagi-same-opponent');
    expect(saved('senior_club_alkkagi_round_v1')).toMatchObject({ opponentIdx: 0, matchDoubleKnockouts: 0 });
    expect(container.querySelectorAll('[data-testid^="alkkagi-stone-"]')).toHaveLength(10);
  });

  it('records an alkkagi win only once when the flick button is tapped twice quickly', async () => {
    const stones = createInitialAlkkagiStones().map((stone) =>
      stone.owner === 'ai' && stone.id !== 'a1' ? { ...stone, alive: false } : stone,
    );
    mocks.values.set('senior_club_alkkagi_round_v1', JSON.stringify({
      opponentIdx: 0, stones, selectedPlayerId: 'p1', selectedTargetId: 'a1',
      powerMode: 'double', matchDoubleKnockouts: 0, bannerText: '계속',
    }));
    await render(screens.AlkkagiBoardScreen);
    const button = container.querySelector<HTMLButtonElement>('[data-testid="btn-alkkagi-flick"]')!;
    await act(async () => { button.click(); button.click(); });
    expect(mocks.arcade.recordAlkkagiWin).toHaveBeenCalledOnce();
    expect(mocks.rpg.recordGameWithNpc).toHaveBeenCalledOnce();
    await press('btn-alkkagi-same-opponent');
    await press('btn-alkkagi-flick');
    expect(saved('senior_club_alkkagi_round_v1').stones.some((stone: { owner: string; alive: boolean }) => stone.owner === 'ai' && !stone.alive)).toBe(true);
  });
});
