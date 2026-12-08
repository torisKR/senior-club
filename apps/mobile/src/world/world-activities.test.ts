// @vitest-environment jsdom
import { act, createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { todayKey } from '@/rpg/daily-reset';
import { advanceSlowLetter, type LetterEvent, type SlowLetter } from '@/rpg/slow-letter';

import { createLife, CROPS, type LifeState } from './life';

const mocks = vi.hoisted(() => ({
  state: null as unknown as { playerPos: { x: number; y: number }; mapId: string; life: LifeState; slowLetter?: SlowLetter },
  notices: [] as string[],
  failSave: false,
  acorns: 0,
  active: true,
  triggerHaptic: vi.fn(),
  bench: false,
  spot: null as null | { id: string; mapId: 'field'; x: number; y: number; name: string; caption: string },
  simple: true,
  water: false,
  spawns: [] as { key: string; x: number; y: number; itemId: string }[],
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  useWindowDimensions: () => ({ height: 568 }),
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => createElement('div', { 'data-testid': testID }, children),
  ScrollView: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  TextInput: () => null,
  Pressable: ({ children, testID, onPress, onPressIn, onPressOut, onLayout, disabled }: { children?: ReactNode; testID?: string; onPress?: (event: unknown) => void; onPressIn?: () => void; onPressOut?: () => void; onLayout?: (event: unknown) => void; disabled?: boolean }) => {
    const layoutRef = useRef(onLayout);
    useEffect(() => layoutRef.current?.({ nativeEvent: { layout: { width: 300, height: 200 } } }), []);
    return createElement('button', {
      'data-testid': testID, disabled,
      onClick: () => onPress?.({ nativeEvent: { locationX: 0, locationY: 0 } }),
      onMouseDown: onPressIn, onMouseUp: onPressOut,
    }, children);
  },
}));
vi.mock('./play/use-simple-play', () => ({ useSimplePlay: () => mocks.simple }));
vi.mock('./play/play-sprites', () => ({ PLAY_SPRITES: {} }));
vi.mock('@/components/game/game-icon', () => ({ GameIcon: () => null }));
vi.mock('@/components/game/pixel-panel', () => ({ pixelFrameStyle: {} }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: ReactNode }) => createElement('div', null, children) },
  useSharedValue: <T,>(initial: T) => useState(() => {
    let value = initial;
    return { get: () => value, set: (next: T) => { value = next; } };
  })[0],
  useAnimatedStyle: (style: () => unknown) => style(),
  cancelAnimation: () => undefined,
  withRepeat: (value: number) => value,
  withTiming: (value: number) => value,
}));
vi.mock('@/components/ui', () => ({
  AppText: ({ children }: { children?: ReactNode }) => createElement('span', null, children),
  SeniorButton: ({ label, testID, onPress }: { label: string; testID: string; onPress: () => void }) =>
    createElement('button', { 'data-testid': testID, onClick: onPress }, label),
}));
vi.mock('@/constants/theme', () => ({ FontWeights: { strong: 'bold' }, Radius: { lg: 12, md: 8 }, Spacing: { sm: 8, md: 16 } }));
vi.mock('@/audio/sound-manager', () => ({ playSfx: vi.fn() }));
vi.mock('@/arcade/arcade-store', () => ({ useArcade: () => ({ state: { soundEnabled: false }, triggerHaptic: mocks.triggerHaptic }) }));
vi.mock('@/rpg/rpg-logic', () => ({
  FARM_PLOTS: [{ x: 10, y: 10 }],
  getVillageTile: (x: number, y: number) => ({ type: mocks.bench && x === 2 && y === 1 ? 'bench' : x === 1 && y === 1 ? 'dock' : mocks.water && x === 21 && y === 20 ? 'water' : 'grass' }),
}));
vi.mock('@/world/maps', () => ({ getMap: () => ({ id: 'field', buildings: [] }), regionName: () => '청솔마을' }));
vi.mock('@/rpg/rpg-sprites', () => ({
  CROP_SPRITES: { lettuce: [1, 2, 3], pepper: [1, 2, 3], tomato: [1, 2, 3] },
  FISH_SPRITES: {}, FORAGE_SPRITES: {}, LIFE_PROP_SPRITES: {}, POSTCARDS: {}, TILE_SPRITES: {},
}));
vi.mock('./explore', () => ({
  FORAGE: { pebble: { name: '고운 조약돌', acorns: 3 }, scallop_shell: { name: '분홍 조개껍데기', acorns: 8 } },
  forageSpawns: () => mocks.spawns,
  photoSpotAt: () => mocks.spot,
}));
vi.mock('./use-world-active', () => ({ useWorldActive: () => mocks.active }));
vi.mock('@/rpg/rpg-store', () => ({ useRpg: () => ({
  state: mocks.state,
  updateSlowLetter: (event: LetterEvent) => {
    if (mocks.failSave || !mocks.state.slowLetter) return false;
    const progressed = advanceSlowLetter(mocks.state.slowLetter, event);
    if (progressed === mocks.state.slowLetter) return false;
    mocks.state.slowLetter = progressed;
    return true;
  },
  applyLife: (change: (current: { life: LifeState; acorns: number }) => { life: LifeState; acorns?: number } | null) => {
    if (mocks.failSave) return false;
    const next = change({ life: mocks.state.life, acorns: mocks.acorns });
    if (!next) return false;
    mocks.state.life = next.life;
    mocks.acorns += next.acorns ?? 0;
    return true;
  },
}) }));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-13T00:00:00Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.state = { playerPos: { x: 1, y: 1 }, mapId: 'field', life: createLife() };
  mocks.notices = [];
  mocks.triggerHaptic.mockClear();
  mocks.failSave = false;
  mocks.acorns = 0;
  mocks.active = true;
  mocks.bench = false;
  mocks.spot = null;
  mocks.simple = true;
  mocks.water = false;
  mocks.spawns = [];
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

it('keeps planting, watering, harvesting, and replanting in the same garden panel', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.playerPos = { x: 10, y: 9 };
  function Scene() {
    const { action, overlay, celebration, finishCelebration } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null,
      createElement('span', { 'data-testid': 'celebration' }, String(celebration)),
      createElement('button', { 'data-testid': 'finish-old', onClick: () => finishCelebration(1) }, 'finish old'),
      overlay);
  }
  const refresh = async () => act(async () => root.render(createElement(Scene)));
  const press = async (id: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    expect(button, id).not.toBeNull();
    await act(async () => button!.click());
  };
  await refresh();
  await press('action');
  mocks.failSave = true;
  await press('plant-lettuce');
  expect(mocks.state.life.garden[0].cropId).toBeNull();
  expect(container.querySelector('[data-testid="celebration"]')?.textContent).toBe('null');
  expect(container.textContent).toContain('심지 못했어요');
  expect(container.querySelector('[data-testid="plant-lettuce"]')).not.toBeNull();
  mocks.failSave = false;
  await press('plant-lettuce');
  expect(mocks.state.life.garden[0].cropId).toBe('lettuce');
  expect(container.querySelector('[data-testid="celebration"]')?.textContent).toBe('1');
  expect(container.textContent).toContain('수확까지 약 2시간');
  await press('garden-water');
  expect(mocks.state.life.garden[0].waterBonusMs).toBeGreaterThan(0);
  expect(container.textContent).toContain('수확까지 약 1시간 30분');
  expect(container.textContent).toContain('오늘 물을 줬어요');
  expect(container.querySelector('[data-testid="celebration"]')?.textContent).toBe('2');
  await press('finish-old');
  expect(container.querySelector('[data-testid="celebration"]')?.textContent).toBe('2');
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
  await act(async () => vi.advanceTimersByTime(30_000));
  expect(container.textContent).toContain('수확하기');
  mocks.failSave = true;
  await press('garden-harvest');
  expect(mocks.state.life.garden[0].cropId).toBe('lettuce');
  expect(mocks.acorns).toBe(0);
  expect(container.textContent).toContain('수확을 저장하지 못했어요');
  mocks.failSave = false;
  await press('garden-harvest');
  expect(mocks.state.life.garden[0].cropId).toBeNull();
  expect(mocks.state.life.items.lettuce).toBe(1);
  expect(mocks.acorns).toBeGreaterThan(0);
  expect(container.textContent).toContain('상추를 수확했어요');
  expect(container.querySelector('[data-testid="plant-tomato"]')).not.toBeNull();
  await press('plant-tomato');
  expect(mocks.state.life.garden[0].cropId).toBe('tomato');
  expect(mocks.state.life.items.lettuce).toBe(1);
});

it('exposes harvest when the open garden panel crosses the ripe boundary', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.playerPos = { x: 10, y: 9 };
  mocks.state.life.garden[0] = {
    cropId: 'lettuce', plantedAtMs: Date.now() - CROPS.lettuce.growMs + 1000,
    wateredDay: todayKey(), waterBonusMs: 0,
  };
  function Scene() {
    const { action, overlay } = useWorldActivities(() => {});
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null,
      overlay);
  }
  await act(async () => root.render(createElement(Scene)));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="action"]')!.click());
  expect(container.querySelector('[data-testid="garden-harvest"]')).toBeNull();
  await act(async () => vi.advanceTimersByTime(1000));
  expect(container.querySelector('[data-testid="garden-harvest"]')).not.toBeNull();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows first discovery only once and preserves catches and inventory on repeated fishing', async () => {
  const { useWorldActivities } = await import('./world-activities');
  function Scene() {
    const { action, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null,
      overlay);
  }
  const press = async (id: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    expect(button, id).not.toBeNull();
    await act(async () => button!.click());
  };
  await act(async () => root.render(createElement(Scene)));
  await press('action');
  await press('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  await press('btn-pull-line');
  expect(container.textContent).toContain('도감에 새로 등록');
  expect(mocks.state.life.fishLog.minnow).toBe(1);
  expect(mocks.state.life.items.minnow).toBe(1);
  await press('btn-cast-again');
  await press('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  await press('btn-pull-line');
  expect(container.textContent).not.toContain('도감에 새로 등록');
  expect(mocks.state.life.fishLog.minnow).toBe(2);
  expect(mocks.state.life.items.minnow).toBe(2);
});

it('allows a relaxed response to a bite and lets the player try again after a missed fish', async () => {
  const { useWorldActivities } = await import('./world-activities');
  function Scene() {
    const { action, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null,
      overlay);
  }
  const press = async (id: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    expect(button, id).not.toBeNull();
    await act(async () => button!.click());
  };
  await act(async () => root.render(createElement(Scene)));
  await press('action');
  await press('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  expect(container.textContent).toContain('천천히 당겨 보세요');
  await act(async () => vi.advanceTimersByTime(4000));
  await press('btn-pull-line');
  expect(mocks.state.life.fishLog.minnow).toBe(1);
  await press('btn-cast-again');
  await press('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  await act(async () => vi.advanceTimersByTime(15_000));
  expect(container.textContent).toContain('물고기는 또 옵니다');
  expect(mocks.state.life.fishLog.minnow).toBe(1);
  expect(container.querySelector('[data-testid="btn-cast-again"]')).not.toBeNull();
});

it('does not require catching a fish for the letter and retries a missed-attempt save', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.slowLetter = { phase: 'chosen', activity: 'fishing', revision: 1 };
  function Scene() {
    const { action, overlay } = useWorldActivities(() => undefined);
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null, overlay);
  }
  const press = async (id: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    expect(button, id).not.toBeNull();
    await act(async () => button!.click());
  };
  await act(async () => root.render(createElement(Scene)));
  await press('action');
  await press('btn-cast-line');
  await press('btn-end-activity');
  await act(async () => vi.advanceTimersByTime(30_000));
  expect(mocks.state.slowLetter.phase).toBe('chosen');
  await press('action');
  await press('btn-cast-line');
  mocks.failSave = true;
  await act(async () => vi.advanceTimersByTime(20_000));
  expect(mocks.state.slowLetter.phase).toBe('chosen');
  expect(container.textContent).toContain('편지에 이 시간을 남기지 못했어요');
  mocks.failSave = false;
  await press('btn-save-fishing-letter');
  expect(mocks.state.slowLetter).toEqual({ phase: 'reply', outcome: { activity: 'fishing', fish: null } });
  expect(mocks.state.life.fishLog).toEqual({});
});

it('pauses the bite window while the village is not active', async () => {
  const { useWorldActivities } = await import('./world-activities');
  function Scene() {
    const { action, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      action ? createElement('button', { 'data-testid': 'action', onClick: action.run }, action.label) : null,
      overlay);
  }
  const render = async () => act(async () => root.render(createElement(Scene)));
  const press = async (id: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    expect(button, id).not.toBeNull();
    await act(async () => button!.click());
  };
  await render();
  await press('action');
  await press('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  await act(async () => vi.advanceTimersByTime(1000));
  mocks.active = false;
  await render();
  await act(async () => vi.advanceTimersByTime(60_000));
  expect(container.textContent).toContain('천천히 당겨 보세요');
  mocks.active = true;
  await render();
  await act(async () => vi.advanceTimersByTime(4000));
  await press('btn-pull-line');
  expect(mocks.state.life.fishLog.minnow).toBe(1);
});

it('offers both fishing and a photograph when they share the same dock', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.spot = { id: 'pond', mapId: 'field', x: 1, y: 1, name: '연못', caption: '물결' };
  function Scene() {
    const { actions, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      ...actions.map((action) => createElement('button', { key: action.label, onClick: action.run }, action.label)),
      overlay);
  }
  await act(async () => root.render(createElement(Scene)));
  const fishing = [...container.querySelectorAll('button')].find((button) => button.textContent === '낚싯대 던지기');
  expect([...container.querySelectorAll('button')].some((button) => button.textContent === '사진 찍기')).toBe(true);
  expect(fishing).toBeDefined();
  await act(async () => fishing!.click());
  expect(container.querySelector('[data-testid="btn-cast-line"]')).not.toBeNull();
  expect([...container.querySelectorAll('button')].some((button) => button.textContent === '사진 찍기')).toBe(false);
});

it('explains a failed photograph save and allows a retry', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.spot = { id: 'pond', mapId: 'field', x: 1, y: 1, name: '연못', caption: '물결' };
  function Scene() {
    const { actions, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      ...actions.map((action) => createElement('button', { key: action.label, onClick: action.run }, action.label)),
      overlay);
  }
  await act(async () => root.render(createElement(Scene)));
  const photo = [...container.querySelectorAll('button')].find((button) => button.textContent === '사진 찍기')!;
  mocks.failSave = true;
  await act(async () => photo.click());
  expect(mocks.notices.at(-1)).toContain('사진을 저장하지 못했어요');
  expect(container.textContent).not.toContain('앨범에 새 사진을 붙였어요');
  mocks.failSave = false;
  await act(async () => photo.click());
  expect(container.textContent).toContain('앨범에 새 사진을 붙였어요');
  expect(mocks.state.life.photos.length).toBe(1);
});

it('retries a rest in place and returns from scenery without another reward', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.bench = true;
  function Scene() {
    const { actions, overlay } = useWorldActivities((notice) => mocks.notices.push(notice));
    return createElement('div', null,
      ...actions.map((action) => createElement('button', { key: action.label, onClick: action.run }, action.label)),
      overlay);
  }
  await act(async () => root.render(createElement(Scene)));
  mocks.failSave = true;
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '앉아 쉬기')!.click());
  expect(container.textContent).toContain('잠시 쉬어 가요');
  expect(container.querySelector('[data-testid="btn-save-diary"]')).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="btn-open-diary"]')!.click());
  expect(container.querySelector('[data-testid="btn-save-diary"]')).not.toBeNull();
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '일지 접기')!.click());
  expect(container.querySelector('[data-testid="btn-save-diary"]')).toBeNull();
  expect(mocks.state.life.lastRestDay).toBeNull();
  expect(container.textContent).toContain('쉬기 보상을 저장하지 못했어요');
  mocks.failSave = false;
  await tap('btn-rest-retry');
  expect(mocks.state.life.lastRestDay).not.toBeNull();
  expect(container.textContent).toContain('한숨 돌렸어요');
  await tap('btn-rest-scenery');
  expect(find('btn-open-diary')).toBeNull();
  expect(find('btn-rest-scenery-back')).not.toBeNull();
  await tap('btn-rest-scenery-back');
  expect(container.textContent).toContain('한숨 돌렸어요');
  await tap('btn-end-activity');
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '앉아 쉬기')!.click());
  expect(container.textContent).toContain('이미 쉬는 시간을 기록했어요');
  expect(mocks.triggerHaptic).toHaveBeenCalledExactlyOnceWith('light');
});

function PlayScene({ useWorldActivities }: { useWorldActivities: typeof import('./world-activities').useWorldActivities }) {
  const { actions, overlay, pose, playing } = useWorldActivities((notice) => mocks.notices.push(notice));
  return createElement('div', null,
    ...actions.map((action) => createElement('button', { key: action.label, 'data-testid': 'action', onClick: action.run }, action.label)),
    createElement('span', { 'data-testid': 'pose' }, String(pose)),
    createElement('span', { 'data-testid': 'playing' }, String(playing)),
    overlay);
}
const find = (id: string) => container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const tap = async (id: string) => {
  expect(find(id), id).not.toBeNull();
  await act(async () => find(id)!.click());
};

it('plays fishing by casting on the water, hooking the bite and holding the reel', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.simple = false;
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  await tap('action');
  expect(find('btn-cast-line')).toBeNull();
  await tap('fishing-water');
  await tap('btn-pull-line');
  expect(mocks.notices.at(-1)).toContain('아직이에요');
  expect(container.textContent).toContain('아직이에요');
  await act(async () => vi.advanceTimersByTime(6000));
  expect(find('fishing-bite-ripple')).not.toBeNull();
  await tap('btn-pull-line');
  // 챔질만으로는 끝나지 않고, 릴을 감아야 낚입니다.
  expect(mocks.state.life.fishLog.minnow).toBeUndefined();
  await act(async () => vi.advanceTimersByTime(2000));
  expect(mocks.state.life.fishLog.minnow).toBeUndefined();
  await act(async () => { find('btn-reel')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  await act(async () => vi.advanceTimersByTime(4000));
  expect(mocks.state.life.fishLog.minnow).toBe(1);
  expect(container.textContent).toContain('낚았어요');
});

it('does not keep reeling automatically after the fishing screen becomes active again', async () => {
  const { useWorldActivities } = await import('./world-activities');
  const render = () => act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  const holdReel = () => act(async () => { find('btn-reel')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  mocks.simple = false;
  await render();
  await tap('action');
  await tap('fishing-water');
  await act(async () => vi.advanceTimersByTime(6000));
  await tap('btn-pull-line');
  await holdReel();
  await act(async () => vi.advanceTimersByTime(1000));
  mocks.active = false;
  await render();
  await act(async () => vi.advanceTimersByTime(30_000));
  mocks.active = true;
  await render();
  await act(async () => vi.advanceTimersByTime(2100));
  expect(mocks.state.life.fishLog.minnow).toBeUndefined();
  expect(find('btn-reel')?.textContent).toContain('꾹 눌러 감기');
  await holdReel();
  await act(async () => vi.advanceTimersByTime(2500));
  expect(mocks.state.life.fishLog.minnow).toBe(1);
});

it('keeps a landed fish retryable when saving fails', async () => {
  const { useWorldActivities } = await import('./world-activities');
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  await tap('action');
  await tap('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  mocks.failSave = true;
  await tap('btn-pull-line');
  expect(mocks.state.life.fishLog.minnow).toBeUndefined();
  expect(mocks.notices.at(-1)).toContain('저장이 잠시 막혀');
  expect(container.textContent).toContain('담지 못했어요');
  expect(find('btn-cast-again')).toBeNull();
  mocks.failSave = false;
  const keep = find('btn-keep-fish')!;
  await act(async () => { keep.click(); keep.click(); });
  expect(mocks.state.life.fishLog.minnow).toBe(1);
  expect(container.textContent).toContain('도감에 새로 등록');
  expect(find('btn-keep-fish')).toBeNull();
});

it('offers coastal fishing beside water and saves the catch to the same journal', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.mapId = 'seaside';
  mocks.state.playerPos = { x: 20, y: 20 };
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  expect(find('action')).toBeNull();
  mocks.water = true;
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  expect(find('action')?.textContent).toBe('낚싯대 던지기');
  await tap('action');
  expect(container.textContent).toContain('바닷가 낚시');
  await tap('btn-cast-line');
  await act(async () => vi.advanceTimersByTime(2000));
  await tap('btn-pull-line');
  expect(mocks.state.life.fishLog.goby).toBe(1);
  expect(mocks.state.life.items.goby).toBe(1);
});

it('finds a foraged item by parting bushes, with a bonus pile and a retryable save', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.playerPos = { x: 5, y: 6 };
  mocks.spawns = [{ key: '5,5', x: 5, y: 5, itemId: 'pebble' }];
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  expect(find('action')?.textContent).toBe('풀숲 헤치기');
  await tap('action');
  // 누르는 것만으로는 얻지 못하고, 덤불을 헤쳐야 합니다.
  expect(mocks.state.life.items.pebble).toBeUndefined();
  expect(find('pose')?.textContent).toBe('harvest');
  await tap('forage-bush-3');
  expect(container.textContent).toContain('빈 덤불이에요');
  await tap('forage-bush-1');
  expect(container.textContent).toContain('도토리 더미를 찾았어요');
  mocks.failSave = true;
  await tap('forage-bush-0');
  expect(mocks.state.life.items.pebble).toBeUndefined();
  expect(container.textContent).toContain('아직 담지 못했어요');
  mocks.failSave = false;
  const keep = find('btn-keep-forage')!;
  await act(async () => { keep.click(); keep.click(); });
  expect(mocks.state.life.items.pebble).toBe(1);
  expect(mocks.acorns).toBe(6);
  expect(mocks.state.life.foraged.keys).toContain('field:5,5');
  expect(container.textContent).toContain('도감에 새로 등록');
  await act(async () => vi.advanceTimersByTime(2000));
  expect(find('btn-end-activity')?.textContent).toBe('바구니 닫기');
  await tap('btn-end-activity');
  expect(find('btn-end-activity')).toBeNull();
});

it('finds and records a new shell by brushing away the beach sand', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.state.mapId = 'seaside';
  mocks.state.playerPos = { x: 5, y: 6 };
  mocks.spawns = [{ key: '5,5', x: 5, y: 5, itemId: 'scallop_shell' }];
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  expect(find('action')?.textContent).toBe('모래밭 살피기');
  await tap('action');
  expect(container.textContent).toContain('반짝이는 모래 더미');
  await tap('forage-bush-0');
  expect(container.textContent).toContain('분홍 조개껍데기를 찾았어요');
  expect(mocks.state.life.items.scallop_shell).toBe(1);
  expect(mocks.state.life.discovered).toContain('scallop_shell');
  expect(mocks.state.life.foraged.keys).toContain('seaside:5,5');
});

it('reports play panels so the screen can switch the joystick off, but not for a rest', async () => {
  const { useWorldActivities } = await import('./world-activities');
  mocks.bench = true;
  await act(async () => root.render(createElement(PlayScene, { useWorldActivities })));
  const pick = (label: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === label)!;
  expect(find('playing')?.textContent).toBe('false');
  await act(async () => pick('낚싯대 던지기').click());
  expect(find('playing')?.textContent).toBe('true');
  // 놀이는 창의 버튼으로만 그만둡니다.
  await tap('btn-end-activity');
  expect(find('playing')?.textContent).toBe('false');
  await act(async () => pick('앉아 쉬기').click());
  expect(find('playing')?.textContent).toBe('false');
});
