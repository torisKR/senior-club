// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { VillageClockProvider, useVillageClock } from './village-clock-context';
import { useVillageTime } from './use-village-time';

const focus = vi.hoisted(() => ({ active: true }));
vi.mock('./use-world-active', () => ({ useWorldActive: () => focus.active }));

it('refreshes clock consumers without re-rendering their parent scene', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  localStorage.clear();
  const root = createRoot(document.createElement('div'));
  const scene = vi.fn();
  const clock = vi.fn();
  function Dial() { clock(useVillageClock().progress); return null; }
  function Scene() { scene(); return createElement(Dial); }
  try {
    await act(async () => root.render(createElement(VillageClockProvider, null, createElement(Scene))));
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(clock.mock.calls.length).toBeGreaterThan(1);
    expect(scene).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('updates the visible phase, catches up on resume, and keeps the epoch after remount', async () => {
  const start = 1710000000000;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(start);
  localStorage.clear();
  const container = document.createElement('div');
  const root = createRoot(container);
  function Clock() { return useVillageTime().label; }
  const draw = () => act(async () => root.render(createElement(Clock)));
  try {
    await draw();
    expect(container.textContent).toBe('아침');
    await act(async () => vi.advanceTimersByTime(600000));
    expect(container.textContent).toBe('점심');
    focus.active = false;
    await draw();
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(start + 1200100);
    focus.active = true;
    await draw();
    await act(async () => vi.advanceTimersByTime(1));
    expect(container.textContent).toBe('저녁');
    await act(async () => root.render(null));
    await draw();
    expect(container.textContent).toBe('저녁');
    await act(async () => vi.advanceTimersByTime(599899));
    expect(container.textContent).toBe('아침');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
