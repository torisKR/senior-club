// @vitest-environment jsdom
import { act, createElement, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import { SEASIDE_MAP } from './maps/seaside';

const mocks = vi.hoisted(() => ({
  active: true,
  setActive: vi.fn(),
  peopleActive: [] as boolean[],
  frame: null as null | ((info: { timeSincePreviousFrame: number }) => void),
  reduceMotion: false,
  cancelBreeze: vi.fn(),
  startBreeze: vi.fn((value: number) => value),
  forageDays: [] as string[],
  position: { x: 4, y: 6 },
  anchor: { x: 4, y: 6, mapId: 'seaside', revision: 0 },
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => createElement('div', { 'data-testid': testID }, children),
  Text: ({ children }: { children?: ReactNode }) => createElement('span', null, children),
}));
vi.mock('expo-image', () => ({ Image: ({ source }: { source: unknown }) => createElement('span', { 'data-source': String(source) }) }));
vi.mock('react-native-reanimated', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return {
    default: { View: box },
    useSharedValue: <T,>(initial: T) => useState(() => {
      let value = initial;
      return { get: () => value, set: (next: T) => { value = next; } };
    })[0],
    useAnimatedStyle: (style: () => unknown) => style(),
    useFrameCallback: (callback: typeof mocks.frame) => { mocks.frame = callback; return useState(() => ({ setActive: mocks.setActive }))[0]; },
    cancelAnimation: mocks.cancelBreeze,
    Easing: { inOut: (value: unknown) => value, sin: () => 0 },
    withTiming: (value: number) => value,
    withRepeat: mocks.startBreeze,
    withDelay: (_delay: number, value: number) => value,
  };
});
vi.mock('react-native-worklets', () => {
  const call = (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args);
  return { scheduleOnRN: call, scheduleOnUI: call };
});
vi.mock('@/arcade/arcade-store', () => ({ useArcade: () => ({ state: { cp: 0 } }) }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => mocks.reduceMotion }));
vi.mock('@/hooks/use-app-state', () => ({ useAppState: () => ({ largeTextEnabled: false }) }));
vi.mock('@/fx/pixel-fx', () => ({ PixelFx: () => null }));
vi.mock('@/rpg/rpg-logic', () => ({ FARM_PLOTS: [] }));
vi.mock('./play/play-sprites', () => ({ PLAY_SPRITES: { bush: 'bush', sandMound: 'sand-mound', spark: 'spark' } }));
vi.mock('./play/fishing-spots', () => ({ fishingMarkers: () => ({ docks: [], shore: [{ x: 5, y: 7 }, { x: 30, y: 7 }] }) }));
vi.mock('@/rpg/rpg-sprites', () => ({
  BUILDING_SPRITES: {}, CROP_SPRITES: {}, PLAYER_POSE_SPRITES: {},
  playerSpriteForTier: () => 1, playerTierForCp: () => 0,
}));
vi.mock('@/rpg/rpg-store', () => ({ useRpg: () => ({ state: {
  playerPos: mocks.position, life: { garden: [], foraged: { day: null, keys: [] } },
}, positionAnchor: mocks.anchor }) }));
vi.mock('./explore', () => ({
  forageSpawns: (_map: unknown, day: string) => {
    mocks.forageDays.push(day);
    return [{ key: 'near', x: 5, y: 6, itemId: 'pebble' }, { key: 'far', x: 30, y: 6, itemId: 'pebble' }];
  },
  PHOTO_SPOTS: [
    { id: 'near', mapId: 'seaside', x: 4, y: 6 },
    { id: 'far', mapId: 'seaside', x: 30, y: 6 },
    { id: 'other', mapId: 'field', x: 4, y: 6 },
  ],
}));
vi.mock('./render/map-chunk', () => ({ MapChunk: () => null, MapBoundaryChunk: () => null, TILE_DP: 48 }));
vi.mock('./render/village-people', () => ({ VillagePeople: ({ active }: { active: boolean }) => { mocks.peopleActive.push(active); return null; } }));
vi.mock('./use-world-active', () => ({ useWorldActive: () => mocks.active }));

function joystickInput(x: number, y: number) {
  let value = { x, y };
  return { get: () => value, set: (next: typeof value) => { value = next; } };
}

it('stops frame work and clears movement when hidden, then resumes it on return', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.active = true;
  mocks.reduceMotion = false;
  mocks.setActive.mockClear();
  mocks.startBreeze.mockClear();
  mocks.cancelBreeze.mockClear();
  mocks.peopleActive = [];
  mocks.forageDays = [];
  const { WorldView } = await import('./world-view');
  const joystick = joystickInput(0.8, -0.4);
  const props = { map: SEASIDE_MAP, joystick, nowMs: 0, onTileChange: vi.fn(), onMovementEnd: vi.fn() };
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(WorldView, props as never)));
  expect(mocks.setActive).toHaveBeenLastCalledWith(true);
  expect(mocks.peopleActive.at(-1)).toBe(true);
  expect(container.querySelector('[data-testid="photo-marker-near"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="photo-marker-far"]')).toBeNull();
  expect(container.querySelector('[data-testid="photo-marker-other"]')).toBeNull();
  expect(container.querySelector('[data-testid="entrance-marker-bus_stop"]')?.textContent).toBe('버스');
  // 해변의 채집물은 모래 더미와 반짝임 표식으로 보입니다.
  expect(container.querySelectorAll('[data-source="sand-mound"]')).toHaveLength(1);
  expect(container.querySelectorAll('[data-source="spark"]')).toHaveLength(1);
  // 물가 낚시 표식은 화면 가까이에 있는 것만 그립니다.
  expect(container.querySelector('[data-testid="fishing-marker-shore-5-7"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="fishing-marker-shore-30-7"]')).toBeNull();
  expect(container.querySelectorAll('[data-source="pebble"]')).toHaveLength(0);
  await act(async () => root.render(createElement(WorldView, { ...props, sceneryOnly: true } as never)));
  expect(mocks.setActive).toHaveBeenLastCalledWith(false);
  expect(mocks.peopleActive.at(-1)).toBe(true);
  expect(mocks.startBreeze).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-testid="photo-marker-near"]')).toBeNull();
  expect(container.querySelector('[data-testid="fishing-marker-shore-5-7"]')).toBeNull();
  expect(container.querySelector('[data-testid="entrance-marker-bus_stop"]')).toBeNull();
  expect(container.querySelectorAll('[data-source="sand-mound"]')).toHaveLength(1);
  expect(container.querySelector('[data-source="spark"]')).toBeNull();
  const firstDay = mocks.forageDays.at(-1);
  await act(async () => root.render(createElement(WorldView, { ...props, nowMs: 86_400_000 } as never)));
  expect(mocks.setActive).toHaveBeenLastCalledWith(true);
  expect(container.querySelector('[data-testid="photo-marker-near"]')).not.toBeNull();
  expect(mocks.forageDays.at(-1)).not.toBe(firstDay);
  expect(mocks.startBreeze).toHaveBeenCalledTimes(1);
  mocks.active = false;
  await act(async () => root.render(createElement(WorldView, props as never)));
  expect(mocks.setActive).toHaveBeenLastCalledWith(false);
  expect(mocks.peopleActive.at(-1)).toBe(false);
  expect(joystick.get()).toEqual({ x: 0, y: 0 });
  expect(mocks.cancelBreeze).toHaveBeenCalled();
  mocks.active = true;
  await act(async () => root.render(createElement(WorldView, props as never)));
  expect(mocks.setActive).toHaveBeenLastCalledWith(true);
  expect(mocks.peopleActive.at(-1)).toBe(true);
  expect(mocks.startBreeze).toHaveBeenCalledTimes(2);
  mocks.reduceMotion = true;
  await act(async () => root.render(createElement(WorldView, props as never)));
  expect(mocks.startBreeze).toHaveBeenCalledTimes(2);
  expect(mocks.cancelBreeze).toHaveBeenCalled();
  await act(async () => root.unmount());
  expect(mocks.setActive).toHaveBeenLastCalledWith(false);
  vi.unstubAllGlobals();
});

it('reports the final UI-thread tile when joystick movement stops', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.active = true;
  mocks.reduceMotion = false;
  const { WorldView } = await import('./world-view');
  const joystick = joystickInput(1, 0);
  const onMovementStart = vi.fn();
  const onMovementEnd = vi.fn();
  const props = { map: SEASIDE_MAP, joystick, nowMs: 0, onMovementStart, onTileChange: vi.fn(), onMovementEnd };
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(WorldView, props as never)));
  for (let index = 0; index < 4; index += 1) await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  expect(onMovementStart).toHaveBeenCalledTimes(1);
  joystick.set({ x: 0, y: 0 });
  await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  expect(onMovementEnd).toHaveBeenCalledExactlyOnceWith(5, 6, 'seaside', 0);
  await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  expect(onMovementEnd).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('flushes the latest UI tile once when leaving the village during a gesture', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.active = true;
  mocks.reduceMotion = false;
  const { WorldView } = await import('./world-view');
  const joystick = joystickInput(1, 0);
  const onMovementEnd = vi.fn();
  const props = { map: SEASIDE_MAP, joystick, nowMs: 0, onTileChange: vi.fn(), onMovementEnd };
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(createElement(WorldView, props as never)));
    for (let index = 0; index < 4; index += 1) await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(joystick.get()).toEqual({ x: 0, y: 0 });
  expect(onMovementEnd).toHaveBeenCalledExactlyOnceWith(5, 6, 'seaside', 0);
});

it('saves the last movement tile immediately when the world becomes inactive', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.active = true;
  mocks.reduceMotion = false;
  const { WorldView } = await import('./world-view');
  const joystick = joystickInput(1, 0);
  const onMovementEnd = vi.fn();
  const props = { map: SEASIDE_MAP, joystick, nowMs: 0, onTileChange: vi.fn(), onMovementEnd };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(WorldView, props as never)));
  for (let index = 0; index < 4; index += 1) await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  mocks.active = false;
  await act(async () => root.render(createElement(WorldView, props as never)));
  expect(onMovementEnd).toHaveBeenCalledExactlyOnceWith(5, 6, 'seaside', 0);
  expect(joystick.get()).toEqual({ x: 0, y: 0 });
  mocks.active = true;
  await act(async () => root.render(createElement(WorldView, props as never)));
  await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
  expect(onMovementEnd).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('keeps the newest joystick position when React renders a previously reported tile', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.active = true;
  const { WorldView } = await import('./world-view');
  const joystick = joystickInput(1, 0);
  const onMovementEnd = vi.fn();
  const onTileChange = vi.fn();
  const props = { map: SEASIDE_MAP, joystick, nowMs: 0, onTileChange, onMovementEnd };
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(createElement(WorldView, props as never)));
    const moveFrame = mocks.frame;
    await act(async () => {
      for (let index = 0; index < 12; index += 1) mocks.frame!({ timeSincePreviousFrame: 50 });
    });
    expect(onTileChange).toHaveBeenLastCalledWith(6, 6, 'seaside', 0);
    mocks.position = { x: 5, y: 6 };
    await act(async () => root.render(createElement(WorldView, props as never)));
    expect(mocks.frame).toBe(moveFrame);

    joystick.set({ x: 0, y: 0 });
    await act(async () => mocks.frame!({ timeSincePreviousFrame: 50 }));
    expect(onMovementEnd).toHaveBeenCalledExactlyOnceWith(6, 6, 'seaside', 0);
  } finally {
    await act(async () => root.unmount());
    mocks.position = { x: 4, y: 6 };
    vi.unstubAllGlobals();
  }
});
