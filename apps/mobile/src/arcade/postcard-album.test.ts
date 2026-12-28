// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const game = vi.hoisted(() => ({
  state: { parkGolfClears: 1, alkkagiWins: 1, sacheonseongClears: 1 },
  saveConflict: false, reduce: false,
}));
vi.mock('./arcade-store', () => ({ useArcade: () => game }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => game.reduce }));
vi.mock('@/fx/pixel-fx', () => ({ PixelFx: () => 'spark' }));
vi.mock('@/components/ui', () => ({
  AppText: ({ children }: { children: ReactNode }) => createElement('p', null, children),
  SeniorButton: ({ label, onPress }: { label: string; onPress: () => void }) => createElement('button', { onClick: onPress }, label),
}));
vi.mock('react-native', () => ({ StyleSheet: { create: Object }, View: ({ children }: { children: ReactNode }) => createElement('div', null, children) }));

beforeEach(() => {
  vi.stubGlobal('require', () => 1);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  game.reduce = game.saveConflict = false;
});
afterEach(() => vi.unstubAllGlobals());

it('celebrates a newly completed stamp, respects reduced motion and avoids false save messages', async () => {
  const { PostcardResult } = await import('./postcard-album');
  const box = document.createElement('div');
  const root = createRoot(box);
  const show = () => act(async () => root.render(createElement(PostcardResult, { sport: 'alkkagiWins', celebrate: true })));
  await show();
  expect(box.textContent).toContain('아침 · 완성');
  expect(box.textContent).toContain('spark');
  expect(box.textContent).toContain('파크골프 2홀');
  game.reduce = true;
  await show();
  expect(box.textContent).not.toContain('spark');
  game.saveConflict = true;
  await show();
  expect(box.textContent).toBe('');
  await act(async () => root.unmount());
});

it('opens the next goal and lets the player revisit a completed scene', async () => {
  const { PostcardAlbum } = await import('./postcard-album');
  const box = document.createElement('div');
  const root = createRoot(box);
  await act(async () => root.render(createElement(PostcardAlbum, { onPlay: vi.fn() })));
  expect(box.textContent).toContain('도장 0/3');
  const previous = Array.from(box.querySelectorAll('button')).find(b => b.textContent?.includes('아침'));
  await act(async () => previous!.click());
  expect(box.textContent).toContain('엽서 완성');
  await act(async () => root.unmount());
});
