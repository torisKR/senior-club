// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { buyFurniture, createLife, type LifeState, placeFurniture } from './life';

const mocks = vi.hoisted(() => ({
  life: null as unknown as LifeState,
  fail: false,
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  useWindowDimensions: () => ({ width: 393, fontScale: 1 }),
  View: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  Pressable: ({ children, testID, onPress, accessibilityState, accessibilityLabel }: {
    children?: ReactNode; testID?: string; onPress: () => void; accessibilityState?: { selected: boolean }; accessibilityLabel?: string;
  }) => createElement('button', {
    'data-testid': testID, 'aria-pressed': accessibilityState?.selected, 'aria-label': accessibilityLabel, onClick: onPress,
  }, children),
}));
vi.mock('@/hooks/use-app-state', () => ({ useAppState: () => ({ largeTextEnabled: false }) }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@/audio/bgm', () => ({ BGM_CLUB_LOUNGE: 1 }));
vi.mock('@/audio/focused-background-audio', () => ({ FocusedBackgroundAudio: () => null }));
vi.mock('@/audio/sound-manager', () => ({ playSfx: vi.fn() }));
vi.mock('@/fx/pixel-fx', () => ({ PixelFx: () => null }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => true }));
vi.mock('@/arcade/arcade-quick-settings', () => ({ ArcadeQuickSettings: () => null }));
vi.mock('@/arcade/arcade-store', () => ({ useArcade: () => ({ state: { soundEnabled: false }, triggerHaptic: vi.fn() }) }));
vi.mock('@/components/ui', () => ({
  AppText: ({ children }: { children?: ReactNode }) => createElement('span', null, children),
  Screen: ({ children }: { children?: ReactNode }) => createElement('main', null, children),
  SectionHeader: ({ title }: { title: string }) => createElement('h2', null, title),
  SeniorButton: ({ label, testID, onPress, disabled }: { label: string; testID?: string; onPress: () => void; disabled?: boolean }) =>
    createElement('button', { 'data-testid': testID, onClick: onPress, disabled }, label),
}));
vi.mock('@/constants/theme', () => ({ FontWeights: { strong: 'bold' }, Radius: { lg: 12, md: 8 }, Spacing: { sm: 8 } }));
vi.mock('@/rpg/rpg-sprites', () => ({ FURNITURE_SPRITES: {}, ONDOL_ROOM: 1 }));
vi.mock('@/rpg/rpg-store', () => ({ useRpg: () => ({
  state: { life: mocks.life, stats: { acorns: 500, dailyMedicationTaken: false } },
  applyLife: (change: (current: { life: LifeState; acorns: number }) => { life: LifeState } | null) => {
    if (mocks.fail) return false;
    const next = change({ life: mocks.life, acorns: 500 });
    if (!next) return false;
    mocks.life = next.life;
    return true;
  },
  takeMedication: vi.fn(),
}) }));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.life = buyFurniture(createLife(), 'radio', 500)!.life;
  mocks.fail = false;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const button = (id: string) => container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const slotLabel = (index: number) => button(`house-slot-${index}`)?.getAttribute('aria-label');

async function press(id: string) {
  const target = button(id);
  expect(target, id).not.toBeNull();
  expect(target?.disabled, id).toBe(false);
  await act(async () => target!.click());
}

async function mount() {
  const { HouseScreen } = await import('./house-screen');
  await act(async () => root.render(createElement(HouseScreen)));
}

it('previews multiple pieces, retains the preview after a save failure, and saves the layout on retry', async () => {
  mocks.life = buyFurniture(mocks.life, 'orchid', 500)!.life;
  await mount();
  await press('house-slot-0');
  await press('place-radio');
  await press('house-slot-1');
  await press('place-orchid');
  expect(slotLabel(0)).toBe('1번 칸, 옛 라디오, 미리보기');
  expect(slotLabel(1)).toBe('2번 칸, 난초 화분, 미리보기');
  expect(mocks.life.houseSlots.slice(0, 2)).toEqual([null, null]);
  mocks.fail = true;
  await press('house-save-layout');
  expect(container.textContent).toContain('가구 배치를 저장하지 못했어요');
  expect(slotLabel(0)).toBe('1번 칸, 옛 라디오, 미리보기');
  expect(mocks.life.houseSlots.slice(0, 2)).toEqual([null, null]);
  mocks.fail = false;
  await press('house-save-layout');
  expect(mocks.life.houseSlots.slice(0, 2)).toEqual(['radio', 'orchid']);
  expect(button('house-save-layout')).toBeNull();
  expect(container.textContent).toContain('새로운 방 배치를 저장했어요');
});

it('undoes the latest change and discards the full preview without moving saved furniture', async () => {
  mocks.life = placeFurniture(mocks.life, 0, 'radio')!;
  await mount();
  await press('house-slot-2');
  await press('place-radio');
  await press('house-slot-2');
  await press('house-preview-clear');
  expect(slotLabel(2)).toBe('3번 칸, 비어 있음');
  await press('house-undo-preview');
  expect(slotLabel(2)).toBe('3번 칸, 옛 라디오, 미리보기');
  await press('house-cancel-preview');
  expect(mocks.life.houseSlots[0]).toBe('radio');
  expect(slotLabel(0)).toBe('1번 칸, 옛 라디오');
  expect(slotLabel(2)).toBe('3번 칸, 비어 있음');
});

it('keeps a newer saved layout when confirming an older preview', async () => {
  await mount();
  await press('house-slot-0');
  await press('place-radio');
  mocks.life = placeFurniture(mocks.life, 4, 'radio')!;
  await press('house-save-layout');
  expect(container.textContent).toContain('저장된 방이 달라졌어요');
  expect(mocks.life.houseSlots[4]).toBe('radio');
  expect(mocks.life.houseSlots[0]).toBeNull();
  await press('house-cancel-preview');
  expect(slotLabel(4)).toBe('5번 칸, 옛 라디오');
});
