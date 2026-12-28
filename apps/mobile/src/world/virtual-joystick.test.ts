// @vitest-environment jsdom
import { act, createElement, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { SharedValue } from 'react-native-reanimated';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type PanUpdate = { x: number; y: number; numberOfPointers: number };
type PanCallbacks = {
  onBegin?: (event: PanUpdate) => void;
  onUpdate?: (event: PanUpdate) => void;
  onFinalize?: (event: undefined, success: boolean) => void;
};

const mocks = vi.hoisted(() => ({
  pan: {} as PanCallbacks,
  listener: null as null | ((state: string) => void),
  layout: null as null | ((event: unknown) => void),
}));

function View({ children, testID, style, onLayout }: {
  children?: ReactNode; testID?: string; style?: unknown; onLayout?: (event: unknown) => void;
}) {
  if (testID === 'joystick-area' && onLayout) mocks.layout = onLayout;
  const flat = Object.assign({}, ...[style].flat(3).filter(Boolean));
  return createElement('div', {
    'data-testid': testID, 'data-x': flat.transform?.[0]?.translateX, 'data-y': flat.transform?.[1]?.translateY,
  }, children);
}

vi.mock('react-native', () => ({
  AppState: { addEventListener: (_event: string, listener: (state: string) => void) => {
    mocks.listener = listener;
    return { remove: () => { mocks.listener = null; } };
  } },
  StyleSheet: { create: <T,>(styles: T) => styles },
  View,
}));
vi.mock('react-native-gesture-handler', () => ({
  Gesture: { Pan: () => {
    const builder = {
      enabled: () => builder, maxPointers: () => builder, minDistance: () => builder, shouldCancelWhenOutside: () => builder,
      onBegin: (cb: PanCallbacks['onBegin']) => { mocks.pan.onBegin = cb; return builder; },
      onUpdate: (cb: PanCallbacks['onUpdate']) => { mocks.pan.onUpdate = cb; return builder; },
      onFinalize: (cb: PanCallbacks['onFinalize']) => { mocks.pan.onFinalize = cb; return builder; },
    };
    return builder;
  } },
  GestureDetector: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('react-native-reanimated', () => ({
  default: { View },
  useSharedValue: <T,>(value: T) => useState(() => {
    let current = value;
    return { get: () => current, set: (next: T) => { current = next; } };
  })[0],
  useAnimatedStyle: (factory: () => unknown) => factory(),
  withSpring: (value: number) => value,
}));
vi.mock('react-native-worklets', () => ({
  scheduleOnUI: (callback: (value: boolean) => void, value: boolean) => callback(value),
}));

function movementVector() {
  let current = { x: 0, y: 0 };
  const set = vi.fn((next: typeof current) => { current = next; });
  return { vector: { get: () => current, set } as unknown as SharedValue<typeof current>, set };
}
const touch = (x: number, y: number, numberOfPointers = 1) => ({ x, y, numberOfPointers });

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.pan = {};
  mocks.listener = null;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('clears the input on background and ignores updates from the old gesture after resume', async () => {
  const { VirtualJoystick } = await import('./virtual-joystick');
  const { vector, set } = movementVector();
  await act(async () => root.render(createElement(VirtualJoystick, { vector, onStep: vi.fn() })));
  mocks.pan.onBegin!(touch(120, 640));
  mocks.pan.onUpdate!(touch(150, 640));
  expect(vector.get().x).toBeGreaterThan(0);
  mocks.listener!('background');
  expect(vector.get()).toEqual({ x: 0, y: 0 });
  mocks.listener!('active');
  mocks.pan.onUpdate!(touch(180, 640));
  mocks.pan.onFinalize!(undefined, false);
  expect(set).toHaveBeenCalledTimes(2);
});

it('ignores a second touch and clears the input when the joystick unmounts', async () => {
  const { VirtualJoystick } = await import('./virtual-joystick');
  const { vector } = movementVector();
  await act(async () => root.render(createElement(VirtualJoystick, { vector, onStep: vi.fn() })));
  mocks.pan.onBegin!(touch(120, 640));
  mocks.pan.onUpdate!(touch(120, 670));
  expect(vector.get().y).toBeGreaterThan(0);
  mocks.pan.onUpdate!(touch(160, 670, 2));
  expect(vector.get()).toEqual({ x: 0, y: 0 });
  mocks.pan.onUpdate!(touch(160, 670));
  expect(vector.get()).toEqual({ x: 0, y: 0 });
  mocks.pan.onBegin!(touch(120, 640));
  mocks.pan.onUpdate!(touch(120, 680));
  await act(async () => root.render(null));
  expect(vector.get()).toEqual({ x: 0, y: 0 });
  expect(mocks.listener).toBeNull();
});

it.each([[4, 5], [210, 280], [355, 630]])('walks from any free point (%i,%i) and stops on release', async (x, y) => {
  const { VirtualJoystick } = await import('./virtual-joystick');
  const { vector } = movementVector();
  await act(async () => root.render(createElement(VirtualJoystick, { vector, onStep: vi.fn() })));
  mocks.pan.onBegin!(touch(x, y));
  const direction = x > 300 ? -1 : 1;
  mocks.pan.onUpdate!(touch(x + 40 * direction, y));
  expect(vector.get().x).toBe(direction);
  mocks.pan.onFinalize!(undefined, true);
  expect(vector.get()).toEqual({ x: 0, y: 0 });
});

it('uses coordinates relative to the gesture area and rests bottom-left on release', async () => {
  const { VirtualJoystick } = await import('./virtual-joystick');
  const { vector } = movementVector();
  const props = { vector, onStep: vi.fn(), restLeft: 16, restBottom: 20 };
  const render = async () => act(async () => root.render(createElement(VirtualJoystick, props)));
  await render();
  mocks.layout!({ nativeEvent: { layout: { height: 800 } } });
  await render();
  const base = () => container.querySelector('[data-testid="virtual-joystick"]')!;
  expect(base().getAttribute('data-x')).toBe('16');
  expect(base().getAttribute('data-y')).toBe(String(800 - 20 - 136));
  mocks.pan.onBegin!(touch(300, 400));
  mocks.pan.onUpdate!(touch(340, 400));
  await render();
  expect(base().getAttribute('data-x')).toBe(String(300 - 68));
  expect(base().getAttribute('data-y')).toBe(String(400 - 68));
  expect(vector.get()).toEqual({ x: 1, y: 0 });
  mocks.pan.onFinalize!(undefined, true);
  await render();
  expect(base().getAttribute('data-x')).toBe('16');
  expect(vector.get()).toEqual({ x: 0, y: 0 });
});
