// @vitest-environment jsdom
import { createRequire } from 'node:module';
import { act, createElement, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMap } from '@/world/maps';
import { WORLD_VERSION } from '@/world/maps/position';
import { letterWalkingGoal } from '@/world/hud/letter-destination';
import { createInitialBonds } from './bond-logic';
import { RpgProvider, useRpg } from './rpg-store';
import { RpgStorageGate } from './rpg-storage-gate';

const mocks = vi.hoisted(() => ({
  saves: new Map<string, string>(),
  cp: 2000,
  backupBlocked: false,
  announce: vi.fn(),
  push: vi.fn(),
  window: { width: 390, height: 800, fontScale: 1 },
  audio: { loop: false, volume: 0, play() {}, pause() {} },
}));
vi.mock('react-native', () => {
  const box = ({ children, testID }: { children?: ReactNode; testID?: string }) => createElement('div', { 'data-testid': testID }, children);
  return {
    AccessibilityInfo: { announceForAccessibility: mocks.announce },
    AppState: { addEventListener: () => ({ remove() {} }) },
    Platform: { select: (options: { default: unknown }) => options.default },
    Alert: { alert() {} }, Linking: { openURL: async () => undefined },
    Modal: ({ visible, children }: { visible: boolean; children?: ReactNode }) => visible ? box({ children }) : null,
    ScrollView: box, View: box,
    Switch: () => null,
    Pressable: ({ children, onPress, testID }: { children?: ReactNode; onPress?: () => void; testID?: string }) => createElement('button', { onClick: onPress, 'data-testid': testID }, children),
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    useWindowDimensions: () => mocks.window,
    PixelRatio: { roundToNearestPixel: (value: number) => value },
  };
});
vi.mock('./rpg-db', () => ({ getRpgStorage: () => ({
  supportsGuardedWrites: true,
  getString: (key: string) => mocks.saves.get(key) ?? null,
  readStringStrict: (key: string) => mocks.saves.get(key) ?? null,
  setString: (key: string, value: string) => mocks.saves.set(key, value),
  guardedWrite: (key: string, expected: string | null, value: string, backup?: { key: string; value: string }) => {
    if ((mocks.saves.get(key) ?? null) !== expected) return 'conflict';
    if (backup) {
      if (mocks.backupBlocked) return 'backup_failed';
      const old = mocks.saves.get(backup.key);
      if (old !== undefined && old !== backup.value) return 'backup_failed';
      mocks.saves.set(backup.key, backup.value);
      if (mocks.saves.get(backup.key) !== backup.value) return 'backup_failed';
    }
    mocks.saves.set(key, value);
    return 'written';
  },
}) }));
vi.mock('expo-audio', () => ({ useAudioPlayer: () => mocks.audio }));
vi.mock('./review-prompt', () => ({ askForReviewAt: vi.fn() }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: mocks.push }), useFocusEffect: () => undefined }));
vi.mock('@/ads/HomeBannerAd', () => ({ HomeBannerAd: () => null }));
vi.mock('@/arcade/arcade-store', () => ({ useArcade: () => ({
  state: { cp: mocks.cp, soundEnabled: false, dailyMissions: { parkGolfDone: false, alkkagiDone: false, sacheonseongDone: false, attendanceStampClaimed: false } },
  rankProgress: { current: { label: mocks.cp >= 3500 ? '클럽 명인(名人)' : '1급 클럽 고수' } },
  claimAttendanceStamp: () => false,
  triggerHaptic: vi.fn(),
}) }));
vi.mock('@/audio/sound-manager', () => ({ playSfx() {} }));
vi.mock('@/fx/pixel-fx', () => ({ PixelFx: () => null }));
vi.mock('@/fx/use-reduce-motion', () => ({ useReduceMotion: () => false }));
vi.mock('@/components/ui', () => {
  const box = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return {
    AppText: box, Card: box, Screen: box, SectionHeader: ({ title }: { title: string }) => createElement('h2', null, title),
    SeniorButton: ({ label, disabled, onPress, testID }: { label: string; disabled?: boolean; onPress?: () => void; testID?: string }) =>
      createElement('button', { disabled, onClick: onPress, 'data-testid': testID }, label),
  };
});
vi.mock('@/hooks/use-effective-safe-area-insets', () => ({ useEffectiveSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) }));
vi.mock('@/hooks/use-app-state', () => ({ useAppState: () => ({ largeTextEnabled: false }) }));
vi.mock('@/world/virtual-joystick', () => ({
  VirtualJoystick: ({ disabled }: { disabled: boolean }) => createElement('div', { 'data-testid': 'joystick', 'data-disabled': String(disabled) }),
}));
vi.mock('./exit-confirm-dialog', () => ({ ExitConfirmDialog: () => null }));
vi.mock('./onboarding-overlay', () => ({ OnboardingOverlay: () => null }));
vi.mock('@/world/world-view', () => ({ WorldView: () => null }));
vi.mock('@/world/use-world-active', () => ({ useWorldActive: () => true }));
vi.mock('@/world/play/use-simple-play', () => ({ useSimplePlay: () => false }));
vi.mock('@/world/play/play-sprites', () => ({ PLAY_SPRITES: {} }));
vi.mock('react-native-reanimated', () => ({ useSharedValue: (initial: number) => { let value = initial; return { get: () => value, set: (next: number) => { value = next; } }; } }));
vi.mock('./rpg-sprites', () => ({ portraitFor: () => 1, itemSprite: () => null, POSTCARDS: { pond: 1 } }));
vi.mock('./use-android-back-exit', () => ({ useAndroidBackExit: () => ({ confirming: false, cancel() {}, confirm() {} }) }));

const extensions = createRequire(import.meta.url).extensions;
const originalM4aLoader = extensions['.m4a'];
let container: HTMLDivElement;
let root: Root;
let current: ReturnType<typeof useRpg>;
let villageScreen: typeof import('./village-map-screen').VillageMapScreen;
function Probe() {
  const value = useRpg();
  useEffect(() => { current = value; }, [value]);
  return null;
}
async function clickTestId(id: string) {
  const button = container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  expect(button, id).not.toBeNull();
  expect(button!.disabled, id).toBe(false);
  await act(async () => button!.click());
}
async function clickLabel(label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  expect(button, label).toBeDefined();
  expect(button!.disabled, label).toBe(false);
  await act(async () => button!.click());
}
async function talkToNearby() {
  // 대화창은 근처에 와도 저절로 열리지 않고, 행동 버튼의 "말 걸기"로 엽니다.
  await clickTestId('btn-world-action');
  const talk = [...container.querySelectorAll('button')].find((item) => /말 걸기/.test(item.textContent ?? ''));
  if (talk) await act(async () => talk.click());
}
async function mount() {
  villageScreen = (await import('./village-map-screen')).VillageMapScreen;
  root = createRoot(container);
  await rerender();
}
async function rerender() {
  await act(async () => root.render(createElement(RpgProvider, null, createElement(Probe),
    createElement(RpgStorageGate, null, createElement(villageScreen)))));
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // Metro replaces these static asset requires on device; the DOM test does not load art.
  extensions['.m4a'] = (module) => { module.exports = 1; };
  mocks.saves.clear(); mocks.cp = 2000; mocks.backupBlocked = false; mocks.push.mockClear();
  mocks.window = { width: 390, height: 800, fontScale: 1 };
  mocks.announce.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container.parentNode?.removeChild(container);
  if (originalM4aLoader) extensions['.m4a'] = originalM4aLoader;
  else delete extensions['.m4a'];
  vi.unstubAllGlobals();
});

describe('village story controls', () => {
  it.each([['parkGolfClears', '/clubs'], ['alkkagiWins', '/events'], ['sacheonseongClears', '/chat']])('opens %s via a village stamp', async (key, route) => {
    await mount();
    await clickTestId('hud-journal');
    await clickTestId('postcard-shortcut');
    await clickTestId('stamp-' + key);
    expect(mocks.push).toHaveBeenCalledWith({ pathname: route, params: { storyChapter: '' } });
  });

  it('keeps the six-act route and plays the optional letter to a saved keepsake', async () => {
    const goal = letterWalkingGoal('walk', 'field')!;
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_2', completedChapterIds: ['chapter_1'],
      worldVersion: WORLD_VERSION, mapId: goal.mapId, playerPos: goal.destination.tiles[0],
      lastSavedTimestampMs: Date.now(), onboarding: { step: 'done', prologueSeen: true },
    }));
    await mount();
    await clickTestId('slow-letter-later');
    expect(container.querySelector('[data-testid="slow-letter-invite"]')).toBeNull();
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('제2막');
    expect(container.querySelector('[data-testid="slow-letter-panel"]')).toBeNull();
    await clickLabel('마을로 돌아가기');
    await clickTestId('hud-journal');
    await clickTestId('slow-letter-journal');
    await clickTestId('slow-letter-choose-walk');
    await clickTestId('slow-letter-guide');
    // Arrival alone does not record an activity, even at the selected bench.
    expect(current.state.slowLetter.phase).toBe('chosen');
    expect(container.querySelector('[data-testid="btn-world-action"]')?.textContent).toBe('쉼터에서 발걸음 멈추기');
    await clickTestId('btn-world-action');
    expect(current.state.slowLetter.phase).toBe('reply');
    await clickTestId('hud-journal');
    await clickTestId('slow-letter-journal');
    await clickTestId('slow-letter-read-reply');
    expect(current.state.slowLetter).toEqual({ phase: 'complete', outcome: { activity: 'walk' } });
    expect(current.state.currentChapterId).toBe('chapter_2');
    expect(current.state.completedChapterIds).toEqual(['chapter_1']);
    expect(current.state.life.houseSlots).toEqual([null, null, null, null, null, null]);
    await clickTestId('btn-close-sheet');
    expect(container.querySelector('[data-testid="slow-letter-journal"]')?.textContent).toContain('다시 읽기');
  });

  it('opens only the selected bag tab and allows a return walk to a saved photo', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', worldVersion: WORLD_VERSION,
      mapId: 'field', playerPos: { x: 31, y: 33 }, lastSavedTimestampMs: Date.now(),
      life: {
        photos: [{ spotId: 'pond', day: '2026-11-28' }],
        diary: [{ day: '2026-11-28', text: '연못가에서 바람이 잦아들었다.' }],
      },
    }));
    await mount();
    await clickTestId('hud-journal');
    expect(container.textContent).toContain('오늘의 느긋한 산책');
    expect(container.textContent).not.toContain('쉼터에서 적은 한 마디');
    await clickTestId('journal-tab-dex');
    expect(container.querySelector('[data-testid="dex-next-discovery"]')).not.toBeNull();
    expect(container.textContent).not.toContain('오늘의 느긋한 산책');
    await clickTestId('journal-tab-diary');
    expect(container.textContent).toContain('연못가에서 바람이 잦아들었다.');
    await clickTestId('journal-tab-album');
    expect(container.textContent).not.toContain('연못가에서 바람이 잦아들었다.');
    expect(container.querySelector('[data-testid="album-guide-pond"]')?.textContent).toBe('다시 가기');
    await clickTestId('album-guide-pond');
    expect(container.querySelector('[data-testid="btn-world-action"]')?.textContent).toBe('사진 찍기');
  });

  it('offers the guided photo directly at the dock while keeping fishing available', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', worldVersion: WORLD_VERSION,
      mapId: 'field', playerPos: { x: 31, y: 33 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    expect(container.querySelector('[data-testid="btn-world-action"]')?.textContent).toBe('활동 선택');
    await clickTestId('hud-map');
    expect(container.querySelector('[data-testid="minimap-preview"]')).not.toBeNull();
    await clickTestId('minimap-tab-destinations');
    expect(container.querySelector('[data-testid="minimap-preview"]')).toBeNull();
    expect(container.querySelector('[data-testid="minimap-guide-photo-pond"]')?.textContent).toContain('지금 있는 곳');
    await clickTestId('minimap-guide-photo-pond');
    expect(container.querySelector('[data-testid="btn-world-action"]')?.textContent).toBe('사진 찍기');
    expect(mocks.announce).toHaveBeenCalledExactlyOnceWith('연못 선착장 (사진)에 도착했어요. 사진 찍기 버튼을 눌러 보세요.');
    expect(current.state.life.photos).toHaveLength(0);
    await clickTestId('btn-world-action-more');
    const otherActions = Array.from(container.querySelectorAll('[data-testid^="world-choice-"]'), (button) => button.textContent);
    expect(otherActions).toContain('낚싯대 던지기');
    expect(otherActions).not.toContain('사진 찍기');
    await clickTestId('world-choice-close');
    await clickTestId('btn-world-action');
    expect(current.state.life.photos).toEqual([{ spotId: 'pond', day: expect.any(String) }]);
    expect(mocks.announce).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ width: 390, height: 800, fontScale: 1 }, true],
    [{ width: 274, height: 488, fontScale: 1.3 }, false],
  ])('keeps the location clear of the player on %o', async (window, roomy) => {
    mocks.window = window;
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', worldVersion: WORLD_VERSION,
      mapId: 'field', playerPos: { x: 30, y: 30 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    const shown = () => [...container.querySelectorAll('div')].map((item) => item.textContent ?? '').filter((text) => /^청솔마을( · |$)/.test(text));
    expect(shown().length).toBeGreaterThan(0);
    expect(shown().some((text) => text.startsWith('청솔마을 · '))).toBe(roomy);
    await clickTestId('hud-map');
    await clickTestId('minimap-tab-destinations');
    await clickTestId('minimap-guide-photo-pond');
    expect(container.textContent).toContain('연못 선착장 (사진) · ');
    expect(shown().length > 0).toBe(roomy);
  });

  it('puts the guided bus first and keeps the destination while changing villages', async () => {
    const stop = getMap('field').buildings.find((building) => building.busStop);
    expect(stop).toBeDefined();
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', worldVersion: WORLD_VERSION,
      mapId: 'field', playerPos: stop?.door, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await clickTestId('hud-journal');
    await clickTestId('journal-tab-album');
    await clickTestId('album-guide-valley');
    await clickTestId('btn-world-action');
    expect(container.querySelector('[data-testid^="bus-to-"]')?.getAttribute('data-testid')).toBe('bus-to-mountain');
    await clickTestId('bus-to-mountain');
    expect(current.state.mapId).toBe('mountain');
    expect(current.state.playerPos).toEqual(getMap('mountain').arrival);
    expect(container.textContent).toContain('계곡 물가 (사진) · ');
  });

  it.each([
    ['chapter_1', '/clubs'], ['chapter_2', '/events'], ['chapter_3', '/chat'],
    ['chapter_4', '/clubs'], ['chapter_5', '/events'], ['chapter_6', '/clubs'],
  ])('passes %s to the story trial route %s', async (chapterId, pathname) => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: chapterId, completedChapterIds: [], completedTrialIds: [], lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await clickTestId('btn-open-story-cutscene');
    await clickLabel('시련 도전하러 가기 ▶');
    expect(mocks.push).toHaveBeenCalledWith({ pathname, params: { storyChapter: chapterId } });
  });

  it('does not pop the dialogue open just because an NPC is nearby', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', completedChapterIds: [], completedTrialIds: [],
      playerPos: { x: 2, y: 7 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    expect(container.querySelector('[data-testid="btn-close-dialogue"]')).toBeNull();
    await talkToNearby();
    expect(container.querySelector('[data-testid="btn-close-dialogue"]')).not.toBeNull();
    const disabled = () => container.querySelector('[data-testid="joystick"]')?.getAttribute('data-disabled');
    expect(disabled()).toBe('false');
    await clickTestId('btn-close-dialogue');
    await clickTestId('hud-journal');
    expect(disabled()).toBe('true');
    expect(container.querySelector('[data-testid="btn-close-dialogue"]')).toBeNull();
  });

  it('clears an earlier story parameter when entering a facility for ordinary play', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', completedChapterIds: [], completedTrialIds: [],
      playerPos: { x: 2, y: 7 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await talkToNearby();
    await clickTestId('btn-enter-facility');
    expect(mocks.push).toHaveBeenCalledWith({ pathname: '/clubs', params: { storyChapter: '' } });
  });

  it('passes the chapter again when retrying after a voluntary continuation', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', completedChapterIds: [], completedTrialIds: [],
      storySkippedTrialIds: ['chapter_1'], lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await clickTestId('btn-open-story-cutscene');
    await clickLabel('시련에 다시 도전하기 ▶');
    expect(mocks.push).toHaveBeenCalledWith({ pathname: '/clubs', params: { storyChapter: 'chapter_1' } });
  });

  it.each(['keep', 'replay'] as const)('requires an explicit %s path and keeps the old history visible', async (choice) => {
    const previous = { currentChapterId: 'chapter_5', completedChapterIds: ['chapter_1', 'chapter_2', 'chapter_3', 'chapter_4'], completedTrialIds: ['chapter_4'], lastSavedTimestampMs: Date.now() };
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify(previous));
    await mount();
    expect(container.textContent).toContain('이전 이야기 이어가기');
    expect(container.textContent).toContain('기존 기록 유지');
    expect(container.textContent).toContain('새 4막부터 보기');
    await clickTestId(`legacy-story-${choice}`);
    expect(current.state.storyLegacyChoice).toBe(choice);
    expect(current.state.currentChapterId).toBe(choice === 'keep' ? 'chapter_5' : 'chapter_4');
    expect(current.state.storyActionFlags).not.toHaveProperty('reopen_tea_room');
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('이전 이야기 기록');
    expect(container.textContent).toContain('chapter_4');
  });

  it('blocks the choice and updates until an actual backup can be verified', async () => {
    const raw = JSON.stringify({ currentChapterId: 'chapter_4', completedChapterIds: ['chapter_1'] });
    mocks.saves.set('senior_club_rpg_state_v1', raw);
    mocks.backupBlocked = true;
    await mount();
    expect(container.textContent).toContain('저장 기록 보호 중');
    expect(container.querySelector('[data-testid="legacy-story-replay"]')).toBeNull();
    expect(mocks.saves.get('senior_club_rpg_state_v1')).toBe(raw);
    mocks.backupBlocked = false;
    await clickTestId('retry-save-protection');
    expect(mocks.saves.get('senior_club_rpg_state_before_story_v3')).toBe(raw);
    expect(container.textContent).toContain('이전 이야기 이어가기');
  });

  it('lets players perform exchange actions and choose an unlocked NPC episode', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      currentChapterId: 'chapter_3', completedChapterIds: ['chapter_1', 'chapter_2'],
      completedTrialIds: ['chapter_1', 'chapter_2'], playerPos: { x: 7, y: 4 }, lastSavedTimestampMs: Date.now(),
      bonds: createInitialBonds().map((bond) => bond.npcId === 'chief' ? { ...bond, points: 50 } : bond),
    }));
    await mount();
    await talkToNearby();
    await clickTestId('story-action-invite_exchange');
    await clickTestId('bond-episode-chief_50');
    await clickTestId('bond-choice-chief_50-prepare');
    expect(container.textContent).toContain('올 사람의 자리를 먼저');
    await clickLabel('돌아가기');
    await act(async () => { current.movePlayer(-5, 8); });
    await talkToNearby();
    await clickTestId('story-action-welcome_exchange');
    await act(async () => current.recordStoryResult({ type: 'sacheonseong', maxCombo: 3, chapterId: 'chapter_3', attemptId: 'story-round' }));
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('완료 · 김 이장');
    expect(container.textContent).toContain('완료 · 이 다도명인');
    expect(container.textContent).toContain('다음 막으로 넘어가기');
  });

  it('requires delivery and a resolved trial before reopening the tea room', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_4', completedChapterIds: ['chapter_1', 'chapter_2', 'chapter_3'],
      completedTrialIds: ['chapter_1', 'chapter_2', 'chapter_3'], playerPos: { x: 12, y: 12 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await talkToNearby();
    await clickTestId('story-action-collect_supplies');
    await act(async () => { current.movePlayer(-10, 0); });
    await talkToNearby();
    expect(container.textContent).toContain('차와 약재 꾸러미를 가지고 있습니다');
    expect(container.textContent).toContain('사천성 연습하기');
    await clickTestId('story-action-deliver_supplies');
    expect(container.querySelector('[data-testid="story-action-reopen_tea_room"]')).toBeNull();
    await act(async () => current.recordStoryResult({ type: 'parkgolf', hole: 1, strokesFromPar: 0, chapterId: 'chapter_4', attemptId: 'story-round' }));
    await clickTestId('story-action-reopen_tea_room');
    expect(current.state.storyActionFlags).toMatchObject({ collect_supplies: 'performed', deliver_supplies: 'performed', reopen_tea_room: 'performed' });
    expect(container.textContent).toContain('다실이 다시 손님을 맞고 있습니다');
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('다실이 다시 문을 열고');
    expect(container.textContent).toContain('다음 막으로 넘어가기');
  });

  it('does not turn an old final completion with unknown trial results into a win', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_6', completedChapterIds: ['chapter_1', 'chapter_2', 'chapter_3', 'chapter_4', 'chapter_5', 'chapter_6'],
      lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('시련 결과는 별도로 기록되지 않았습니다');
    expect(container.textContent).toContain('이전 완료 기록 · 시련 결과 미상');
    expect(current.state.completedTrialIds).not.toContain('chapter_6');
  });

  it('offers continuation after three failures while retaining the CP gate and honest ending', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_6', completedChapterIds: ['chapter_1', 'chapter_2', 'chapter_3', 'chapter_4', 'chapter_5'],
      completedTrialIds: ['chapter_1', 'chapter_2', 'chapter_3', 'chapter_4', 'chapter_5'], lastSavedTimestampMs: Date.now(),
      bonds: createInitialBonds().map((bond) => bond.npcId === 'chief' ? { ...bond, points: 200 } : bond),
    }));
    await mount();
    await clickTestId('btn-open-story-cutscene');
    expect(container.querySelector('[data-testid="btn-continue-story-after-failures"]')).toBeNull();
    await act(async () => {
      for (const attemptId of ['1', '2', '3']) current.recordStoryResult({ type: 'parkgolf', hole: 3, outcome: 'failure', chapterId: 'chapter_6', attemptId });
    });
    await clickTestId('btn-continue-story-after-failures');
    expect(container.textContent).toContain('시련 미완수');
    expect(container.textContent).toContain('3500 CP (현재 2000)');
    expect(mocks.cp).toBe(2000);
    mocks.cp = 3500;
    await rerender();
    await clickLabel('여섯 막 이야기 마무리하기');
    await clickTestId('btn-open-story-cutscene');
    expect(container.textContent).toContain('여섯 막 이야기 완료');
    expect(container.textContent).toContain('현재 CP 등급: 클럽 명인(名人) (3500 CP)');
    expect(container.textContent).toContain('회관 문을 함께 열 사람');
    expect(current.state.completedTrialIds).not.toContain('chapter_6');
    expect(mocks.cp).toBe(3500);
  });

  it('stops rapid joystick steps at a wall even before the screen re-renders', async () => {
    mocks.saves.set('senior_club_rpg_state_v1', JSON.stringify({
      storyVersion: 3, currentChapterId: 'chapter_1', completedChapterIds: [], completedTrialIds: [],
      playerPos: { x: 7, y: 14 }, lastSavedTimestampMs: Date.now(),
    }));
    await mount();
    let moves: boolean[] = [];
    const onBlocked = vi.fn();
    await act(async () => { moves = [current.movePlayer(1, 0), current.stepPlayer(1, 0, onBlocked) === 'moved']; });
    expect(moves).toEqual([true, false]); // (29,30)은 돌담 — 옛 저장 (7,14)는 들녘 좌표 (27,30)으로 옮겨짐
    expect(current.state.playerPos).toEqual({ x: 28, y: 30 });
    expect(onBlocked).toHaveBeenCalledExactlyOnceWith('field', 29, 30);
  });
});
