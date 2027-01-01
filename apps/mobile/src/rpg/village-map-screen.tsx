import { Image } from 'expo-image';
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';

import { HomeBannerAd } from '@/ads/HomeBannerAd';
import { PostcardAlbum } from '@/arcade/postcard-album';
import { useArcade } from '@/arcade/arcade-store';
import { ArcadeSaveNotice } from '@/arcade/arcade-save-notice';
import { FocusedBackgroundAudio } from '@/audio/focused-background-audio';
import { playSfx } from '@/audio/sound-manager';
import { AppText, SeniorButton } from '@/components/ui';
import { FontWeights, LineHeights, Spacing } from '@/constants/theme';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { useEffectiveSafeAreaInsets } from '@/hooks/use-effective-safe-area-insets';
import { useAppState } from '@/hooks/use-app-state';
import { IdlePanel } from '@/world/panels/idle-panel';
import { AlbumPanel, DexPanel } from '@/world/panels/dex-panel';
import { JournalPanel } from '@/world/panels/journal-panel';
import { OutingPanel } from '@/world/panels/outing-panel';
import { useSharedValue } from 'react-native-reanimated';

import { BusSheet } from '@/world/hud/bus-sheet';
import { canRecordLetterWalk, letterWalkingGoal, LETTER_WALK_ACTION } from '@/world/hud/letter-destination';
import { Minimap } from '@/world/hud/minimap';
import { walkingDestinations, type WalkingGoal } from '@/world/hud/walking-destinations';
import { walkingDirection, walkingRoutesTo } from '@/world/hud/walking-route';
import { getMap, MAP_IDS, regionName, type MapId } from '@/world/maps';
import { boundaryNameAt } from '@/world/render/boundary-edges';
import { useVillageClock, VillageClockProvider } from '@/world/village-clock-context';
import { VirtualJoystick } from '@/world/virtual-joystick';
import { WorldView } from '@/world/world-view';
import { useWorldActivities, type WorldAction } from '@/world/world-activities';

import { ExitConfirmDialog } from './exit-confirm-dialog';
import { NPC_DISPLAY, PROMOTION_LINES, WALK_LINES } from './companion-lines';
import { BOND_ENDING_LINES, BOND_EPISODES } from './bond-episodes';
import { canClaimDailyWalk, closestNpc, getBond, NPC_IDS, type NpcId } from './bond-logic';
import { todayKey } from './daily-reset';
import { OnboardingOverlay } from './onboarding-overlay';
import { useAndroidBackExit } from './use-android-back-exit';
import { findNearbyNpc, getVillageTile } from './rpg-logic';
import { isStoryActionAvailable, STORY_ACTIONS, storyStatus, storyTrialCompleted, trialResolved } from './story-progress';
import { STORY_CONTINUATION_DIALOGUE } from './story-data';
import { portraitFor } from './rpg-sprites';
import { useRpg } from './rpg-store';
import { letterRevision, normalizeSlowLetter, type LetterActivity, type LetterEvent } from './slow-letter';
import { LETTER_ENVELOPE, SlowLetterPanel } from './slow-letter-panel';
import { GameIcon } from '@/components/game/game-icon';
import { TypewriterText } from '@/components/game/typewriter-text';

import { HudStats } from './hud-stats';
import { askForReviewAt } from './review-prompt';
import { villageHudLayout } from './village-hud-layout';
import { hud } from './village-hud-styles';
import { villageStyles as styles } from './village-styles';
import { AMBIENCE_REST_SHORE, AMBIENCE_REST_WIND, BGM_CLUB_LOUNGE } from '@/audio/bgm';

const CLOCK_ART = [
  require('../../assets/game/rpg/pixel/postcards/morning.png'),
  require('../../assets/game/rpg/pixel/postcards/midday.png'),
  require('../../assets/game/rpg/pixel/postcards/evening.png'),
];
const HUD_BAG = require('../../assets/game/rpg/pixel/hud/bag.png');
const HUD_STORY = require('../../assets/game/rpg/pixel/hud/story.png');
const HUD_MENU = require('../../assets/game/rpg/pixel/hud/menu.png');
/** 안내 문구가 화면에 머무는 시간 */
const NOTICE_MS = 4000;
/** 아침 체조를 하는 마을 광장 (3 x 3) */
const PLAZA = { minX: 26, maxX: 28, minY: 22, maxY: 24 };
const HUD_MAP = require('../../assets/game/rpg/pixel/gameui/mapicon.png');
const JOURNAL_TABS = [
  { id: 'outing', label: '산책' },
  { id: 'dex', label: '도감' },
  { id: 'album', label: '앨범' },
  { id: 'diary', label: '일지' },
] as const;
type JournalTab = (typeof JOURNAL_TABS)[number]['id'];

function offlineDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`;
  return minutes > 0 ? `${minutes}분` : `${Math.floor(seconds)}초`;
}

function VillageStatus({ rankLabel, vitality, acorns, heartWarmth, maxVitality, setStatusHeight }: {
  rankLabel: string; vitality: number; acorns: number; heartWarmth: number; maxVitality: number;
  setStatusHeight: (height: number) => void;
}) {
  const clock = useVillageClock();
  const [reading, setReading] = useState(false);
  useEffect(() => {
    let live = true;
    const subscription = AccessibilityInfo.addEventListener?.('screenReaderChanged', setReading);
    void AccessibilityInfo.isScreenReaderEnabled?.().then(value => { if (live) setReading(value); }).catch(() => undefined);
    return () => { live = false; subscription?.remove(); };
  }, []);
  return (
    <View pointerEvents={reading ? 'auto' : 'none'} style={hud.statusCard} onLayout={(event) => setStatusHeight(event.nativeEvent.layout.height)} accessible
      accessibilityLabel={`${clock.label}, ${rankLabel}, 활력 ${vitality}, 도토리 ${acorns}개, 마음 온도 ${heartWarmth}도`}>
      <View style={hud.statusHeader}>
        <Image source={CLOCK_ART[clock.phase]} accessible={false} style={hud.badge} contentFit="contain" />
        <AppText variant="caption" numberOfLines={1} style={[hud.rankText, { flexShrink: 1 }]}>{rankLabel}</AppText>
        <View>
          <AppText variant="caption" style={hud.locationText}>{clock.label}</AppText>
          <View style={{ height: 3, backgroundColor: '#496451' }}>
            <View style={{ height: 3, backgroundColor: ['#FFD187', '#ACEDCD', '#FF9B80'][clock.phase],
              width: `${Math.max(3, Math.round(clock.progress * 100))}%` }} />
          </View>
        </View>
      </View>
      <View style={hud.barTrack}>
        <View style={[hud.barFill, { width: `${Math.round((vitality / maxVitality) * 100)}%` }]} />
      </View>
      <HudStats vitality={vitality} acorns={acorns} warmth={heartWarmth} />
    </View>
  );
}

export function VillageMapScreen() {
  return <VillageClockProvider><VillageScene /></VillageClockProvider>;
}

function VillageScene() {
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const fadeTransition = reduceMotion === false ? 'fade' : 'none';
  const slideTransition = reduceMotion === false ? 'slide' : 'none';
  const { rankProgress, state: arcadeState, toggleSound, toggleHaptic, toggleReduceMotion, triggerHaptic } = useArcade();
  const {
    state,
    saveProtection,
    resolveLegacyStory,
    currentChapter,
    pendingOfflineReward,
    claimOfflineReward,
    advanceChapter,
    continueStoryAfterFailures,
    performStoryAction,
    chooseBondEpisode,
    stepPlayer,
    walkTo,
    savePosition,
    travelTo,
    doMorningGym,
    takeMedication,
    advanceOnboarding,
    bonds,
    companionId,
    heartWarmth,
    startCompanion,
    stopCompanion,
    claimDailyWalk,
    retrySaveProtection,
    updateSlowLetter,
  } = useRpg();

  const [sheet, setSheet] = useState<'journal' | 'menu' | 'letter' | null>(null);
  const letterFromJournal = useRef(false);
  const [hideLetterInvite, setHideLetterInvite] = useState(false);
  const letter = state.slowLetter ?? normalizeSlowLetter(null);
  const letterWalkRevision = letterRevision(letter, 'walk');
  const [journalTab, setJournalTab] = useState<JournalTab>('outing');
  const journalScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // 근처에 왔다고 대화창이 저절로 뜨면 화면이 갑자기 바뀝니다. 말을 걸었을 때만 엽니다.
  const [openedNpcId, setOpenedNpcId] = useState<string | null>(null);
  const [companionDialogueOpen, setCompanionDialogueOpen] = useState(false);
  const [companionLineIndex, setCompanionLineIndex] = useState(0);
  const [npcLine, setNpcLine] = useState<{ npcId: string; index: number } | null>(null);
  const lastStepHapticAt = useRef(Number.NEGATIVE_INFINITY);
  const insets = useEffectiveSafeAreaInsets();
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionChoiceAt, setActionChoiceAt] = useState<string | null>(null);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [guidance, setGuidance] = useState<WalkingGoal | null>(null);
  const letterGuidance = useRef<WalkingGoal | null>(null);
  const [busOpen, setBusOpen] = useState(false);
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  // 안드로이드 뒤로가기 → 종료 확인 (홈 탭에서만)
  const backActionRef = useRef<(() => boolean) | null>(null);
  const backExit = useAndroidBackExit(backActionRef);
  const prologueOpen = saveProtection === 'ready' && state.storyLegacyChoice !== 'pending' && state.onboarding.step === 'prologue';
  const activityCovered = prologueOpen || sheet !== null || minimapOpen || busOpen || storyModalOpen || episodeId !== null || backExit.confirming ||
    (saveProtection === 'ready' && (Boolean(pendingOfflineReward) || state.storyLegacyChoice === 'pending'));
  const activities = useWorldActivities(setActionNotice, activityCovered);
  const walkClaimAvailable = companionId !== null && canClaimDailyWalk(getBond(bonds, companionId), todayKey(new Date(activities.nowMs)));
  const actionLocation = `${state.mapId}:${state.playerPos.x}:${state.playerPos.y}`;
  const actionChoiceOpen = actionChoiceAt === actionLocation;
  // 안내 문구는 잠시 보여 주고 스스로 사라집니다.
  useEffect(() => {
    if (!actionNotice) return;
    const timer = setTimeout(() => setActionNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [actionNotice]);
  const chapterStatus = storyStatus(state, arcadeState.cp);
  const trialDone = storyTrialCompleted(state);
  const trialSkipped = state.storySkippedTrialIds.includes(currentChapter.id);
  const chapterActions = STORY_ACTIONS.filter((action) => action.chapterId === currentChapter.id);
  const recordedLegacyChapter = state.storyLegacyChoice === 'keep' && currentChapter.id === 'chapter_4' && state.completedChapterIds.includes('chapter_4');
  const showOutro = chapterStatus.kind === 'finished' || (trialResolved(state) && chapterStatus.kind !== 'actions') || recordedLegacyChapter;
  const unknownLegacyResult = chapterStatus.kind === 'finished' && !trialDone && !trialSkipped;
  const activeEpisode = BOND_EPISODES.find((episode) => episode.id === episodeId);
  const episodeBond = activeEpisode ? getBond(bonds, activeEpisode.npcId) : null;
  const chosenEpisodeOption = activeEpisode?.choices.find((choice) => choice.id === episodeBond?.sceneChoices?.[activeEpisode.id]);
  const [promotionFx, setPromotionFx] = useState(false);
  const closestNpcId = useMemo(() => closestNpc(bonds), [bonds]);
  // 아침 체조·약 복용 성공 시 마을 위에 잠깐 피어오르는 회복 이펙트 (key로 재시작)
  const [healFxKey, setHealFxKey] = useState(0);
  const { width: viewportWidth, height: viewportHeight, fontScale } = useWindowDimensions();
  const { largeTextEnabled, toggleLargeText } = useAppState();
  const [statusHeight, setStatusHeight] = useState(0);
  const hudDetailTop = insets.top + Math.max(132, Spacing.sm + statusHeight + Spacing.sm);
  const wideHud = fontScale >= 1.4 || largeTextEnabled;
  const lineHeights = LineHeights[largeTextEnabled ? 'large' : 'standard'];
  const { icon: hudIconSize, gap: hudGap, shortLocation, guideFocusY, tutorialTop } = villageHudLayout({
    height: viewportHeight, top: insets.top, bottom: insets.bottom, detailTop: hudDetailTop,
    captionLine: lineHeights.caption * fontScale, buttonLine: lineHeights.key * fontScale,
  });
  const compactLocation = shortLocation || (viewportWidth < 360 && wideHud);
  const stackRoutine = viewportWidth < 360 || fontScale >= 1.3 || largeTextEnabled;
  const wrapJournalTabs = viewportWidth < 380 || stackRoutine;

  const currentTile = useMemo(
    () => getVillageTile(state.playerPos.x, state.playerPos.y, state.mapId),
    [state.playerPos.x, state.playerPos.y, state.mapId],
  );

  const nearbyNpc = useMemo(
    () => findNearbyNpc(state.playerPos.x, state.playerPos.y, state.mapId, companionId),
    [state.playerPos.x, state.playerPos.y, state.mapId, companionId],
  );

  const handleStep = (dx: number, dy: number) => {
    setActionChoiceAt(null);
    setCompanionDialogueOpen(false);
    setOpenedNpcId(null);
    activities.cancel();
    let blocker = '장애물';
    const result = stepPlayer(dx, dy, (mapId, x, y) => { blocker = boundaryNameAt(getMap(mapId), x, y); });
    const direction = dx < 0 ? '왼쪽' : dx > 0 ? '오른쪽' : dy < 0 ? '위쪽' : '아래쪽';
    if (result === 'blocked') {
      const now = Date.now();
      if (now - lastStepHapticAt.current >= 1200) {
        lastStepHapticAt.current = now;
        triggerHaptic('light');
      }
      const notice = `${direction}은 ${blocker} 때문에 지나갈 수 없어요.`;
      if (actionNotice === notice) AccessibilityInfo.announceForAccessibility(notice);
      setActionNotice(notice);
      return;
    }
    if (result === 'save_failed') {
      const notice = '이동을 완료하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
      if (actionNotice === notice) AccessibilityInfo.announceForAccessibility(notice);
      setActionNotice(notice);
      return;
    }
    advanceOnboarding('moved');
    setActionNotice(null);
    AccessibilityInfo.announceForAccessibility(`${direction}으로 한 칸 이동했어요.`);
  };

  // 조이스틱 방향은 UI 스레드가 매 프레임 읽습니다.
  const joystick = useSharedValue({ x: 0, y: 0 });
  const map = getMap(state.mapId);
  const busTarget = guidance && guidance.mapId !== map.id ? getMap(guidance.mapId) : null;
  const busStop = busTarget ? map.buildings.find((building) => building.busStop) : undefined;
  const destination = busTarget
    ? walkingDestinations(map).find(({ id }) => id === busStop?.id) ?? null
    : guidance?.destination ?? null;
  const routeFrom = useMemo(() => destination ? walkingRoutesTo(map, destination.tiles) : null, [destination, map]);
  const route = useMemo(() => routeFrom?.(state.playerPos) ?? null, [routeFrom, state.playerPos]);
  const arrived = route?.length === 1;
  const arrivalActionIds = arrived ? destination?.actionIds : undefined;
  let guidanceText = route && destination ? walkingDirection(route, destination.name) : null;
  if (arrived) {
    if (busTarget) guidanceText = `${busTarget.name}행 버스를 타세요.`;
    else if (arrivalActionIds?.length) guidanceText = '도착했어요.';
    else guidanceText = `${guidanceText} 주위를 둘러보세요.`;
  }
  if (busTarget && route && route.length > 1) guidanceText = `버스 정류장까지 · ${walkingDirection(route)}`;
  const lastTurn = useRef('');
  const nextDirection = destination && route?.[1] &&
    `${map.id}:${destination.id}:${route[1].x - route[0].x},${route[1].y - route[0].y}`;
  const finishGuidance = route?.length === 0 || (arrived && !busTarget && !arrivalActionIds?.length);

  const startGuidance = (goal: WalkingGoal) => {
    letterGuidance.current = null;
    setSheet(null);
    setMinimapOpen(false);
    if (goal.mapId !== map.id && !map.buildings.some((building) => building.busStop)) {
      setActionNotice('이곳에서는 다른 마을로 가는 버스를 탈 수 없어요.');
      return;
    }
    lastTurn.current = '';
    setActionNotice(activities.overlay ? '지금 활동을 닫으면 길 안내가 이어져요.' : null);
    setGuidance(goal);
  };
  const guideLetter = (activity: LetterActivity | 'home') => {
    const goal = letterWalkingGoal(activity, map.id);
    if (!goal) {
      setSheet(null);
      setActionNotice('여기서 가는 길을 찾지 못했어요. 다른 활동도 고를 수 있어요.');
      return;
    }
    startGuidance(goal);
    letterGuidance.current = goal;
    if (guidance && (guidance.mapId !== goal.mapId || guidance.destination.id !== goal.destination.id)) {
      setActionNotice('편지의 길 안내로 바꿨어요.');
    }
  };
  const openLetter = (fromJournal: boolean) => {
    letterFromJournal.current = fromJournal;
    setHideLetterInvite(true);
    if (letter.phase === 'invited' && !letter.dismissed && saveProtection === 'ready') {
      updateSlowLetter({ kind: 'dismiss' });
    }
    setSheet('letter');
  };
  const closeSheet = () => setSheet(sheet === 'letter' && letterFromJournal.current ? 'journal' : null);
  const updateLetterFromSheet = (event: LetterEvent) => {
    const saved = updateSlowLetter(event);
    if (saved && event.kind === 'choose' && letterGuidance.current) {
      const previous = letterGuidance.current;
      setGuidance((current) => current === previous ? null : current);
      letterGuidance.current = null;
    }
    return saved;
  };

  const cancelActivity = activities.cancel;
  const handleMovementStart = useCallback(() => {
    setActionChoiceAt(null);
    setCompanionDialogueOpen(false);
    setOpenedNpcId(null);
    cancelActivity();
  }, [cancelActivity, setActionChoiceAt, setCompanionDialogueOpen, setOpenedNpcId]);
  const handleTileChange = useCallback((x: number, y: number, sourceMapId: MapId, sourceRevision: number) => {
    if (walkTo(x, y, sourceMapId, sourceRevision)) advanceOnboarding('moved');
  }, [advanceOnboarding, walkTo]);
  const handleMovementEnd = useCallback((x: number, y: number, sourceMapId: MapId, sourceRevision: number) => {
    if (walkTo(x, y, sourceMapId, sourceRevision)) savePosition();
  }, [savePosition, walkTo]);
  const handleTravel = (to: typeof state.mapId) => {
    setBusOpen(false);
    setOpenedNpcId(null);
    if (travelTo(to)) {
      setGuidance((goal) => goal?.mapId === map.id ? null : goal);
      setCompanionDialogueOpen(false);
      setActionNotice(`${getMap(to).name}에 도착했어요.`);
    } else {
      setActionNotice('이동을 저장하지 못했어요. 잠시 뒤 다시 버스를 타 주세요.');
    }
  };

  const enterPlace = (route: string) => {
    // 돌아왔을 때 대화창이 저절로 다시 열리지 않게 닫아 둡니다.
    setOpenedNpcId(null);
    // 튜토리얼 3단계는 파크골프 입장으로만 완료됩니다.
    if (route === '/clubs') advanceOnboarding('openedParkGolf');
    router.push({ pathname: route, params: { storyChapter: '' } } as Href);
  };

  const handleMorningGym = () => {
    if (state.lastDailyResetDate === todayKey() && state.stats.dailyMorningGymDone) {
      advanceOnboarding('gymDone');
      setActionNotice('오늘 아침 체조는 이미 상쾌하게 마치셨습니다.');
    } else {
      if (!doMorningGym()) {
        setActionNotice('체조 기록을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
        return;
      }
      advanceOnboarding('gymDone');
      setHealFxKey((key) => key + 1);
      setActionNotice('기운찬 아침 체조 완료! 활력을 채우고 연륜 +50 EXP를 얻었어요.');
    }
  };

  const handleTakeMedication = () => {
    if (state.lastDailyResetDate === todayKey() && state.stats.dailyMedicationTaken) {
      setActionNotice('오늘 혈압약과 영양제를 이미 복용하셨습니다.');
    } else {
      if (!takeMedication()) {
        setActionNotice('복약 기록을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
        return;
      }
      setHealFxKey((key) => key + 1);
      setActionNotice('약 복용 완료! 활력이 가득 차오르고 마을 덕망이 올랐습니다.');
    }
  };

  const handleClaimDailyWalk = () => {
    if (!companionId) return;
    if (!canClaimDailyWalk(getBond(bonds, companionId), todayKey())) {
      setActionNotice('오늘은 이미 함께 걸었어요. 내일 또 만나요.');
      return;
    }
    const claimed = claimDailyWalk();
    if (claimed) playSfx('chime', arcadeState.soundEnabled);
    setActionNotice(
      claimed
        ? `${NPC_DISPLAY[companionId].name}와의 산책 완료! 유대 +15 · 마음 온도를 채웠어요.`
        : '산책 보상을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
    );
  };

  const companionDialogueNpc = companionDialogueOpen && companionId
    ? MAP_IDS.flatMap((id) => getMap(id).npcs).find((npc) => npc.id === companionId) ?? null : null;
  const dialogueNpc = companionDialogueNpc ?? (nearbyNpc && nearbyNpc.id === openedNpcId ? nearbyNpc : null);
  useEffect(() => {
    backActionRef.current = () => {
      if (activities.watchingScenery) {
        activities.showRestPanel();
        return true;
      }
      if (activities.overlay) {
        activities.cancel();
        return true;
      }
      if (dialogueNpc) {
        setCompanionDialogueOpen(false);
        setNpcLine(null);
        setOpenedNpcId(null);
        return true;
      }
      return false;
    };
    return () => { backActionRef.current = null; };
  }, [activities, dialogueNpc]);
  const doorHere = map.buildings.find(
    (building) => (building.facilityRoute || building.busStop) && building.door.x === state.playerPos.x && building.door.y === state.playerPos.y,
  );
  const onPlaza = state.mapId === 'field' && state.playerPos.x >= PLAZA.minX && state.playerPos.x <= PLAZA.maxX
    && state.playerPos.y >= PLAZA.minY && state.playerPos.y <= PLAZA.maxY;
  // 겹치는 장소에서는 입장·대화·생활 활동을 모두 고를 수 있습니다.
  const placeAction: WorldAction | null = doorHere?.busStop
    ? { id: doorHere.id, label: '버스 타기', run: () => setBusOpen(true) }
    : doorHere?.facilityRoute
    ? { id: doorHere.id, label: `${doorHere.name}\n들어가기`, run: () => enterPlace(doorHere.facilityRoute!) }
    : null;
  const talkAction = nearbyNpc && !dialogueNpc
    ? { id: `talk-${nearbyNpc.id}`, label: `${nearbyNpc.name}에게 말 걸기`, run: () => setOpenedNpcId(nearbyNpc.id) }
    : null;
  const letterWalkAction: WorldAction | null = letterWalkRevision !== null
    && saveProtection === 'ready' && canRecordLetterWalk(state.mapId, state.playerPos) ? {
      id: LETTER_WALK_ACTION,
      label: '쉼터에서 발걸음 멈추기',
      run: () => {
        const saved = updateSlowLetter({ kind: 'activity', revision: letterWalkRevision, outcome: { activity: 'walk' } });
        setActionNotice(saved ? '김 이장의 답장이 왔어요. 가방에서 읽을 수 있어요.' : '산책을 기록하지 못했어요. 제자리에서 다시 시도해 주세요.');
      },
    } : null;
  const availableActions: WorldAction[] = activities.overlay ? [] : [
    ...(placeAction ? [placeAction] : []),
    ...(talkAction ? [talkAction] : []),
    ...activities.actions,
    ...(letterWalkAction ? [letterWalkAction] : []),
    ...(onPlaza && !state.stats.dailyMorningGymDone ? [{ id: 'morning-gym', label: '아침 체조', run: handleMorningGym }] : []),
  ];
  const guidedActions = arrivalActionIds ? availableActions.filter(({ id }) => arrivalActionIds.includes(id)) : [];
  const directAction = guidedActions.length === 1 ? guidedActions[0] : null;
  const worldAction = directAction ?? (availableActions.length === 1 ? availableActions[0] : null);
  const canChoose = availableActions.length > 1;
  const choices = directAction ? availableActions.filter((action) => action !== directAction) : guidedActions.length > 1
    ? [...guidedActions, ...availableActions.filter((action) => !guidedActions.includes(action))]
    : availableActions;
  const chooseAction = () => setActionChoiceAt(actionLocation);
  const runWorldAction = (action: WorldAction) => {
    setActionChoiceAt(null);
    if (arrivalActionIds?.includes(action.id) && !busTarget) setGuidance(null);
    action.run();
  };
  const modalOpen = prologueOpen || sheet !== null || minimapOpen || busOpen || storyModalOpen || Boolean(activeEpisode) ||
    (actionChoiceOpen && canChoose) || backExit.confirming ||
    (saveProtection === 'ready' && (Boolean(pendingOfflineReward) || state.storyLegacyChoice === 'pending'));

  const panelOpen = Boolean(activities.overlay || dialogueNpc);
  const previousLetterPhase = useRef(letter.phase);
  useEffect(() => {
    const previous = previousLetterPhase.current;
    previousLetterPhase.current = letter.phase;
    if (previous !== 'chosen' || letter.phase !== 'reply') return;
    const frame = requestAnimationFrame(() => setActionNotice('김 이장의 답장이 왔어요. 가방에서 읽을 수 있어요.'));
    return () => cancelAnimationFrame(frame);
  }, [letter.phase]);
  const showLetterInvite = Boolean(state.slowLetter) && letter.phase === 'invited' && !letter.dismissed && !hideLetterInvite
    && saveProtection === 'ready' && state.onboarding.step === 'done'
    && activities.active && !modalOpen && !panelOpen && !guidance && !actionNotice;
  const watchingScenery = activities.watchingScenery;
  const guiding = Boolean(guidance && guidanceText) && !panelOpen;
  const tutorialVisible = saveProtection === 'ready' && state.storyLegacyChoice !== 'pending' && state.onboarding.step !== 'done' && !panelOpen;
  const shoreAmbience = activities.fishingWater === 'sea' || (activities.resting && map.id === 'seaside');
  const activityAmbience = activities.resting || shoreAmbience;
  const announcementKey = arrived && arrivalActionIds?.length && destination
    ? `${map.id}:${destination.id}:arrived`
    : nextDirection;
  const announcement = arrived && arrivalActionIds?.length && destination && !busTarget
    ? `${destination.name}에 도착했어요.${directAction ? ` ${directAction.label.replace(/\s+/g, ' ')} 버튼을 눌러 보세요.` : ''}`
    : guidanceText;
  useEffect(() => {
    if (modalOpen || panelOpen || !finishGuidance || !guidanceText) return;
    const frame = requestAnimationFrame(() => {
      setGuidance(null);
      setActionNotice(guidanceText);
    });
    return () => cancelAnimationFrame(frame);
  }, [modalOpen, panelOpen, finishGuidance, guidanceText]);
  useEffect(() => {
    if (!announcementKey) { lastTurn.current = ''; return; }
    if (!modalOpen && !panelOpen && lastTurn.current !== announcementKey && announcement) {
      lastTurn.current = announcementKey;
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [modalOpen, panelOpen, announcementKey, announcement]);
  const { vitality, maxVitality, acorns } = state.stats;
  const rankLabel = rankProgress.current.label;
  // 타일 이동이 상태 숫자나 메뉴 버튼까지 다시 그리게 하지 않습니다.
  const topHud = useMemo(() => (
    <View pointerEvents="box-none" style={[hud.top, { paddingTop: insets.top + Spacing.sm }]}>
      <VillageStatus rankLabel={rankLabel} vitality={vitality} acorns={acorns} heartWarmth={heartWarmth}
        maxVitality={maxVitality} setStatusHeight={setStatusHeight} />
      <View pointerEvents="box-none" style={{ gap: hudGap }}>
        <HudButton wide={wideHud} iconSize={hudIconSize} testID="hud-journal" icon={HUD_BAG} label="가방" onPress={() => setSheet('journal')} />
        <HudButton wide={wideHud} iconSize={hudIconSize} testID="btn-open-story-cutscene" icon={HUD_STORY} label="이야기" onPress={() => setStoryModalOpen(true)} />
        <HudButton wide={wideHud} iconSize={hudIconSize} testID="hud-menu" icon={HUD_MENU} label="메뉴" onPress={() => setSheet('menu')} />
        <HudButton wide={wideHud} iconSize={hudIconSize} testID="hud-map" icon={HUD_MAP} label="지도" onPress={() => setMinimapOpen(true)} />
      </View>
    </View>
  ), [acorns, heartWarmth, hudGap, hudIconSize, insets.top, maxVitality, rankLabel, vitality, wideHud]);
  const noticeToast = (
    <View pointerEvents="none" style={hud.noticeToast}>
      <AppText accessibilityLiveRegion="polite" variant="bodyStrong" style={hud.noticeText}>{actionNotice}</AppText>
    </View>
  );
  const selectJournalTab = (tab: JournalTab) => {
    journalScroll.current?.scrollTo({ y: 0, animated: false });
    setJournalTab(tab);
  };

  return (
    <View testID="village-map-screen" style={hud.worldRoot}>
      {/* 화면 전체가 마을입니다 — 카메라가 주인공을 따라갑니다. */}
      <View style={StyleSheet.absoluteFill}>
        <WorldView map={map} joystick={joystick} onMovementStart={handleMovementStart} onTileChange={handleTileChange}
          onMovementEnd={handleMovementEnd} pose={activities.pose} celebration={activities.celebration}
          celebrationProp={activities.celebrationProp} onCelebrationDone={activities.finishCelebration}
          nowMs={activities.nowMs} paused={modalOpen} sceneryOnly={watchingScenery}
          focusY={panelOpen && !watchingScenery ? 0.27 : guiding ? guideFocusY : 0.5} route={route} />
      </View>
      {/* 떠다니는 조이스틱: 마을 빈 곳 어디든 누른 자리에서 시작합니다 (HUD·대화창은 이 층 위). */}
      {!watchingScenery && (
        <VirtualJoystick
          key={map.id}
          vector={joystick}
          onStep={handleStep}
          disabled={modalOpen || !activities.active || activities.playing}
          reduceMotion={reduceMotion}
          restLeft={Spacing.md}
          restBottom={insets.bottom + Spacing.md}
        />
      )}
      {healFxKey > 0 && !watchingScenery ? (
        <PixelFx key={healFxKey} name="heal" scale={1.6} onDone={() => setHealFxKey(0)} style={styles.healFxLayer} />
      ) : null}
      <FocusedBackgroundAudio source={BGM_CLUB_LOUNGE} enabled={arcadeState.soundEnabled && !activityAmbience} />
      {activityAmbience && arcadeState.soundEnabled ? (
        <FocusedBackgroundAudio
          source={shoreAmbience ? AMBIENCE_REST_SHORE : AMBIENCE_REST_WIND}
          enabled={activities.active}
        />
      ) : null}

      {/* 안드로이드 하드웨어 뒤로가기 종료 확인 */}
      <ExitConfirmDialog
        visible={backExit.confirming}
        onCancel={backExit.cancel}
        onConfirm={backExit.confirm}
        reduceMotion={reduceMotion}
      />

      <Modal visible={actionChoiceOpen && canChoose} transparent animationType={fadeTransition} onRequestClose={() => setActionChoiceAt(null)}>
        <View style={[styles.modalBackdrop, { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + Spacing.md }]}>
          <ScrollView style={hud.choiceScroll} contentContainerStyle={hud.choiceContent}>
            <AppText variant="sectionTitle" style={hud.choiceTitle}>무엇을 할까요?</AppText>
            {choices.map((item, index) => (
              <SeniorButton key={item.id} testID={`world-choice-${index}`} label={item.label} variant="primary"
                onPress={() => runWorldAction(item)} />
            ))}
            <SeniorButton testID="world-choice-close" label="닫기" variant="secondary" onPress={() => setActionChoiceAt(null)} />
          </ScrollView>
        </View>
      </Modal>

      {/* 0. 오프라인 방치 보상 수령 모달 */}
      {pendingOfflineReward && saveProtection === 'ready' && state.storyLegacyChoice !== 'pending' && !prologueOpen ? (
        <Modal visible transparent animationType={fadeTransition}>
          <View style={[styles.modalBackdrop, { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + Spacing.md }]}>
            <ScrollView style={hud.rewardScroll}>
            <View style={styles.offlineRewardCard}>
              <GameIcon name="gift" size={64} />
              <AppText variant="sectionTitle" style={styles.offlineTitle}>
                어르신, 편히 쉬고 오셨습니까?
              </AppText>
              <AppText variant="body" style={styles.offlineDesc}>
                마을 시설에 배치된 이웃 동료들이 쉬는 동안 부지런히 수련과 살림을 도왔습니다! ({offlineDuration(pendingOfflineReward.cappedElapsedSec)} 누적)
              </AppText>
              <View style={styles.rewardBox}>
                <View style={styles.rewardRow}>
                  <GameIcon name="acorn" />
                  <AppText variant="bodyStrong" style={{ color: '#0E5142', flexShrink: 1 }}>
                    도토리 +{pendingOfflineReward.earnedAcorns.toLocaleString()}개 획득
                  </AppText>
                </View>
                <View style={styles.rewardRow}>
                  <GameIcon name="quest" />
                  <AppText variant="bodyStrong" style={{ color: '#855B00', flexShrink: 1 }}>
                    연륜 +{pendingOfflineReward.earnedExp.toLocaleString()} EXP 누적
                  </AppText>
                </View>
              </View>
              <SeniorButton
                testID="btn-claim-offline-reward"
                label="감사히 받기 (+수령)"
                variant="accent"
                onPress={() => claimOfflineReward(false)}
              />
            </View>
            </ScrollView>
          </View>
        </Modal>
      ) : null}

      {/* 유대 에피소드는 선택과 그 결과를 저장해 다시 열어볼 수 있습니다. */}
      <Modal visible={Boolean(activeEpisode)} transparent animationType={slideTransition} onRequestClose={() => setEpisodeId(null)}>
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.storyCutsceneCard} contentContainerStyle={styles.storyCutsceneContent}>
            {activeEpisode && episodeBond ? <>
              <AppText variant="sectionTitle" style={{ color: '#FCF9F2' }}>{activeEpisode.title}</AppText>
              <AppText variant="caption" style={{ color: '#F0BF4F' }}>
                {NPC_DISPLAY[activeEpisode.npcId].name} · 유대 {activeEpisode.threshold}
              </AppText>
              <AppText variant="body" style={styles.storyLineText}>{activeEpisode.dialogue}</AppText>
              {chosenEpisodeOption ? <>
                <AppText variant="body" style={styles.storyLineText}>선택: {chosenEpisodeOption.label}</AppText>
                <AppText variant="body" style={styles.storyLineText}>{chosenEpisodeOption.response}</AppText>
              </> : episodeBond.scenesSeen.includes(activeEpisode.id) ? (
                <AppText variant="body" style={styles.storyLineText}>이전에 함께한 이야기입니다.</AppText>
              ) : activeEpisode.choices.map((choice) => (
                <SeniorButton
                  key={choice.id}
                  testID={`bond-choice-${activeEpisode.id}-${choice.id}`}
                  label={choice.label}
                  variant="secondary"
                  onPress={() => chooseBondEpisode(activeEpisode.npcId, activeEpisode.id, choice.id)}
                />
              ))}
            </> : null}
            <SeniorButton label="돌아가기" variant="secondary" onPress={() => setEpisodeId(null)} />
          </ScrollView>
        </View>
      </Modal>

      {/* 여섯 막의 이야기와 CP 등급은 각각 표시합니다. */}
      <Modal visible={storyModalOpen} transparent animationType={slideTransition} onRequestClose={() => setStoryModalOpen(false)}>
        {storyModalOpen ? (
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.storyCutsceneCard} contentContainerStyle={styles.storyCutsceneContent}>
            <View style={styles.storyHeaderBadge}>
              <AppText variant="caption" style={{ color: '#F0BF4F', fontFamily: FontWeights.strong }}>
                {currentChapter.title} · {currentChapter.rankRequirement}
              </AppText>
            </View>
            <View style={styles.storyDialogueBox}>
              {(showOutro
                ? recordedLegacyChapter ? ['저장된 4막 완료 기록을 이어갑니다. 새 다실 이야기의 사건은 확인되지 않았습니다.']
                  : unknownLegacyResult ? ['이전에 마친 이야기를 이어받았습니다. 시련 결과는 별도로 기록되지 않았습니다.']
                  : trialSkipped ? STORY_CONTINUATION_DIALOGUE[currentChapter.id] ?? [] : currentChapter.outroDialogue
                : currentChapter.introDialogue).map((line, i) => (
                <AppText key={i} variant="body" style={styles.storyLineText}>{line}</AppText>
              ))}
              {currentChapter.id === 'chapter_6' && chapterStatus.kind === 'finished' ? <>
                <AppText variant="bodyStrong" style={{ color: '#F0BF4F' }}>여섯 막 이야기 완료</AppText>
                <AppText variant="body" style={styles.storyLineText}>
                  현재 CP 등급: {rankProgress.current.label} ({arcadeState.cp} CP) · 명인 등급은 3,500 CP부터
                </AppText>
                {NPC_IDS.filter((npcId) => getBond(bonds, npcId).points >= 200).map((npcId) => (
                  <AppText key={npcId} variant="body" style={styles.storyLineText}>{BOND_ENDING_LINES[npcId]}</AppText>
                ))}
              </> : null}
            </View>
            {state.storyLegacyArchive ? <View style={styles.climaxNotice}>
              <AppText variant="bodyStrong" style={{ color: '#0E5142' }}>이전 이야기 기록</AppText>
              <AppText variant="caption" style={{ color: '#24382B' }}>
                완료한 막: {state.storyLegacyArchive.completedChapterIds.join(', ') || '없음'}
              </AppText>
              <AppText variant="caption" style={{ color: '#24382B' }}>
                이전 시련 기록: {state.storyLegacyArchive.completedTrialIds.join(', ') || '없음'} · 4막의 이야기 종류는 확인되지 않았습니다.
              </AppText>
            </View> : null}
            <View style={styles.climaxNotice}>
              <AppText variant="bodyStrong" style={{ color: '#0E5142' }}>
                시련: {currentChapter.climaxTrial.opponentName}
              </AppText>
              <AppText variant="caption" style={{ color: '#24382B' }}>{currentChapter.climaxTrial.description}</AppText>
              <AppText variant="caption" style={{ color: '#24382B' }}>
                {recordedLegacyChapter ? '이전 4막 기록 · 새 시련 결과 미상' : trialDone ? '시련 달성' : trialSkipped ? '시련 미완수 · 이야기 계속 선택' : unknownLegacyResult ? '이전 완료 기록 · 시련 결과 미상' : `시련 실패 ${state.storyTrialFailures[currentChapter.id] ?? 0}/3`}
              </AppText>
            </View>
            {chapterActions.length ? <View style={styles.climaxNotice}>
              <AppText variant="bodyStrong" style={{ color: '#0E5142' }}>마을에서 함께할 일</AppText>
              {chapterActions.map((action) => <AppText key={action.id} variant="caption" style={{ color: '#24382B' }}>
                {state.storyActionFlags[action.id] === 'performed' ? '완료' : state.storyActionFlags[action.id] === 'legacy' ? '이전 이야기 기록' : '남음'} · {NPC_DISPLAY[action.npcId].name}: {action.label}
              </AppText>)}
              {chapterActions.some((action) => !state.storyActionFlags[action.id]) ?
                <AppText variant="caption" style={{ color: '#24382B' }}>마을에서 해당 인물에게 다가가 차례로 행동해 주세요.</AppText> : null}
            </View> : null}
            <View style={{ gap: Spacing.sm }}>
              {chapterStatus.kind !== 'finished' && !trialDone && !recordedLegacyChapter ? <SeniorButton
                label={trialSkipped ? '시련에 다시 도전하기 ▶' : '시련 도전하러 가기 ▶'}
                variant="accent"
                onPress={() => {
                  setStoryModalOpen(false);
                  router.push({ pathname: currentChapter.climaxTrial.targetRoute, params: { storyChapter: currentChapter.id } } as Href);
                }}
              /> : null}
              {chapterStatus.kind === 'trial' && (state.storyTrialFailures[currentChapter.id] ?? 0) >= 3 ? <SeniorButton
                testID="btn-continue-story-after-failures"
                label="시련을 마치지 않고 이야기 계속하기"
                variant="secondary"
                onPress={continueStoryAfterFailures}
              /> : null}
              {chapterStatus.kind === 'trial' && (state.storyTrialFailures[currentChapter.id] ?? 0) >= 3 ?
                <AppText variant="caption" style={styles.storyLineText}>시련 승리나 CP는 추가되지 않습니다. 계속 도전할 수도 있습니다.</AppText> : null}
              <SeniorButton
                label={
                  chapterStatus.kind === 'ready'
                    ? chapterStatus.isFinal ? '여섯 막 이야기 마무리하기' : 'alreadyRecorded' in chapterStatus ? '이전 기록으로 다음 막 보기' : '다음 막으로 넘어가기'
                    : chapterStatus.kind === 'rank'
                      ? `다음 이야기까지 ${chapterStatus.requiredCp} CP (현재 ${arcadeState.cp})`
                      : chapterStatus.kind === 'actions' ? '마을에서 남은 일을 마쳐 주세요'
                        : chapterStatus.kind === 'finished' ? '이야기 완결' : '시련을 먼저 마쳐 주세요'
                }
                variant="secondary"
                disabled={chapterStatus.kind !== 'ready'}
                onPress={() => {
                  if (!advanceChapter(arcadeState.cp)) {
                    Alert.alert('이야기 진행 안내', '진행을 저장하지 못했거나 조건이 바뀌었어요. 다시 확인해 주세요.');
                    return;
                  }
                  playSfx('chime', arcadeState.soundEnabled);
                  setPromotionFx(true);
                  setStoryModalOpen(false);
                  void askForReviewAt('promotion');
                }}
              />
              <SeniorButton label="마을로 돌아가기" variant="secondary" onPress={() => setStoryModalOpen(false)} />
            </View>
          </ScrollView>
        </View>
        ) : null}
      </Modal>

      {/* 이전 4막이 어느 이야기인지 알 수 없으므로 직접 이어갈 경로를 고릅니다. */}
      <Modal visible={saveProtection === 'ready' && state.storyLegacyChoice === 'pending'} transparent animationType={fadeTransition} onRequestClose={() => undefined}>
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.storyCutsceneCard} contentContainerStyle={styles.storyCutsceneContent}>
            <AppText variant="sectionTitle" style={{ color: '#FCF9F2' }}>이전 이야기 이어가기</AppText>
            <AppText variant="body" style={styles.storyLineText}>
              저장된 4막은 예전 이야기와 새 이야기에서 같은 이름을 사용했습니다. 이어갈 방법을 골라 주세요.
            </AppText>
            <AppText variant="body" style={styles.storyLineText}>
              {state.storyLegacyKeepChapterId === 'chapter_6' ? '기존 기록 유지는 예전 마지막 막을 새 6막에서 이어갑니다.' : '기존 기록 유지는 현재 막 위치와 완료 기록을 그대로 이어갑니다.'} 새 4막부터 보기는 이전 기록을 보관하고 새 이야기를 다시 시작합니다.
            </AppText>
            <AppText variant="body" style={styles.storyLineText}>
              기존 소지품과 구매 기록은 유지되며 이미 받은 막 보상은 다시 지급되지 않습니다.
            </AppText>
            <SeniorButton testID="legacy-story-keep" label="기존 기록 유지" variant="accent" onPress={() => resolveLegacyStory('keep')} />
            <SeniorButton testID="legacy-story-replay" label="새 4막부터 보기" variant="secondary" onPress={() => resolveLegacyStory('replay')} />
          </ScrollView>
        </View>
      </Modal>


      {/* 승급 축하 금빛 폭죽 연출 — pixelfx `ui/confetti` 시트를 3.5초 재생 */}
      {promotionFx && !watchingScenery ? (
        <View
          pointerEvents="none"
          style={[styles.promotionFxLayer, { height: Math.max(320, viewportHeight * 0.6) }]}>
          <PixelFx name="promotion" scale={1.5} onDone={() => setPromotionFx(false)} />
          {closestNpcId ? (
            <View style={styles.promotionNpcLine}>
              <AppText variant="caption" style={{ color: '#F0BF4F', fontFamily: FontWeights.strong }}>
                {NPC_DISPLAY[closestNpcId].name}
              </AppText>
              <AppText variant="body" style={{ color: '#FCF9F2', textAlign: 'center' }}>
                {PROMOTION_LINES[closestNpcId]}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : null}

      {watchingScenery ? null : topHud}

      {/* 현재 위치 · 안내 토스트 · 동행 표시 */}
      {!watchingScenery && (
        <View pointerEvents="none" style={[hud.toastStack, { top: hudDetailTop, right: wideHud ? 112 : 96 }]}>
          {/* 낮은 화면에서 길을 안내할 때는 주인공을 가리지 않게 안내만 둡니다. */}
          {guiding && shortLocation ? null : (
            <View style={hud.locationPill}>
              <AppText variant="caption" style={hud.locationText}>
                {regionName(state.mapId, state.playerPos.x, state.playerPos.y)}{compactLocation ? '' : ` · ${currentTile.name ?? '길'}`}
              </AppText>
            </View>
          )}
          {guiding && guidance ? (
            <View style={hud.locationPill}>
              <AppText variant="caption" style={hud.locationText}>{guidance.destination.name} · {guidanceText}</AppText>
            </View>
          ) : null}
          {companionId ? (
            <View style={hud.locationPill}>
              <AppText variant="caption" style={hud.locationText}>{NPC_DISPLAY[companionId].name}와 산책 중</AppText>
            </View>
          ) : null}
          {actionNotice && !panelOpen ? noticeToast : null}
        </View>
      )}

      {/* ── 하단: 튜토리얼 + RPG 대화창 + 조이스틱 + 행동 버튼 ── */}
      <View pointerEvents="box-none" style={[
        hud.bottom, { paddingBottom: insets.bottom + Spacing.md }, tutorialVisible && { maxHeight: viewportHeight - tutorialTop },
      ]}>
        {/* 최초 1회 프롤로그 + 3단계 튜토리얼 배너 (위쪽 메뉴·길 안내와 겹치지 않게 조작부 바로 위) */}
        {tutorialVisible && !watchingScenery ? (
          <>
            <OnboardingOverlay reduceMotion={reduceMotion} />
            <View pointerEvents="none" style={hud.tutorialGap} />
          </>
        ) : null}
        {/* 창이 열려 있으면 안내는 창 바로 위에 — 위로 올린 주인공을 가리지 않게 */}
        {actionNotice && panelOpen && !watchingScenery ? noticeToast : null}
        {showLetterInvite ? (
          <View testID="slow-letter-invite" style={[hud.quickSettings, { width: '100%', maxWidth: 360, alignSelf: 'center' }]}>
            <AppText variant="bodyStrong" style={hud.settingsTitle}>김 이장이 편지를 두고 갔어요.</AppText>
            <SeniorButton testID="slow-letter-open" label="편지 읽기" variant="primary" onPress={() => openLetter(false)} />
            <SeniorButton testID="slow-letter-later" label="나중에" variant="secondary" onPress={() => {
              setHideLetterInvite(true);
              if (!updateSlowLetter({ kind: 'dismiss' })) setActionNotice('편지는 나들이 가방에서 다시 읽을 수 있어요.');
            }} />
          </View>
        ) : null}
        {activities.overlay}
        {dialogueNpc && !activities.overlay ? (
          <View style={[styles.dialogueCard, hud.dialogue, { maxHeight: viewportHeight * 0.42 }]}>
            <View style={styles.dialogueHeader}>
              <View style={styles.npcPortraitCircle}>
                <Image source={portraitFor(dialogueNpc.id)} style={styles.npcPortraitImage} contentFit="cover" accessibilityLabel={`${dialogueNpc.name} 초상화`} />
              </View>
              <View style={styles.dialogueNameplate}>
                <AppText variant="caption" style={{ color: '#D8B384' }}>{dialogueNpc.title}</AppText>
                <AppText variant="sectionTitle" style={{ color: '#FCF9F2' }}>{dialogueNpc.name}</AppText>
              </View>
              <Pressable testID="btn-close-dialogue" accessibilityRole="button" accessibilityLabel="대화창 닫기" onPress={() => { setCompanionDialogueOpen(false); setNpcLine(null); setOpenedNpcId(null); }} style={hud.closeBtn}>
                <AppText variant="bodyStrong" style={{ color: '#FCF9F2' }}>✕</AppText>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ gap: Spacing.sm }}>
              <TypewriterText
                reduceMotion={reduceMotion !== false}
                style={styles.dialogueLine}
                text={`"${companionDialogueNpc && companionId ? WALK_LINES[companionId][companionLineIndex % WALK_LINES[companionId].length] : dialogueNpc.dialogue[(npcLine?.npcId === dialogueNpc.id ? npcLine.index : 0) % dialogueNpc.dialogue.length]}"`}
              />
              {companionDialogueNpc && companionId && WALK_LINES[companionId].length > 1 ? (
                <SeniorButton label="다른 이야기 듣기" variant="secondary" onPress={() => setCompanionLineIndex((index) => index + 1)} />
              ) : !companionDialogueNpc && dialogueNpc.dialogue.length > 1 ? (
                <SeniorButton label="다른 이야기 듣기" variant="secondary" onPress={() => setNpcLine((current) => ({ npcId: dialogueNpc.id, index: current?.npcId === dialogueNpc.id ? current.index + 1 : 1 }))} />
              ) : null}
              {!companionDialogueNpc && dialogueNpc.id === 'tea_manager' && state.currentChapterId === 'chapter_4' && !state.storyActionFlags.reopen_tea_room ? (
                <AppText variant="body" style={styles.dialogueLine}>다실은 손님맞이를 쉬고 있어요. 준비를 마치면 함께 문을 열어요.</AppText>
              ) : !companionDialogueNpc && dialogueNpc.id === 'tea_manager' && state.storyActionFlags.reopen_tea_room ? (
                <AppText variant="body" style={styles.dialogueLine}>다실이 다시 손님을 맞고 있습니다.</AppText>
              ) : null}
              {!companionDialogueNpc && dialogueNpc.id === 'tea_manager' && state.currentChapterId === 'chapter_4' && state.storyActionFlags.collect_supplies && !state.storyActionFlags.deliver_supplies ? (
                <AppText variant="body" style={styles.dialogueLine}>강 원장의 차와 약재 꾸러미를 가지고 있습니다.</AppText>
              ) : null}
              {STORY_ACTIONS.filter((action) => !companionDialogueNpc && action.npcId === dialogueNpc.id && isStoryActionAvailable(state, action.id)).map((action) => (
                <SeniorButton key={action.id} testID={`story-action-${action.id}`} label={action.label} variant="accent"
                  onPress={() => { setActionNotice(performStoryAction(action.id) ? action.notice : '행동을 저장하지 못했거나 조건이 바뀌었어요. 다시 확인해 주세요.'); }} />
              ))}
              {dialogueNpc.facilityRoute && !companionDialogueNpc ? (
                <SeniorButton
                  testID="btn-enter-facility"
                  label={dialogueNpc.id === 'tea_manager' && state.currentChapterId === 'chapter_4' && !state.storyActionFlags.reopen_tea_room
                    ? '사천성 연습하기 ▶' : dialogueNpc.facilityLabel ?? '시설 입장하기 ▶'}
                  variant="accent"
                  onPress={() => enterPlace(dialogueNpc.facilityRoute!)}
                />
              ) : null}
              {/* 새 지도의 주민은 유대·동행 대상이 아닙니다. */}
              {(NPC_IDS as readonly string[]).includes(dialogueNpc.id) ? (
              <SeniorButton
                testID="btn-walk-together"
                label={companionId === dialogueNpc.id ? '산책 마치기 · 헤어지기' : '같이 걸을까요?'}
                variant="secondary"
                onPress={() => {
                  if (companionId === dialogueNpc.id) {
                    setActionNotice(stopCompanion() ? '산책을 마치고 인사를 나눴습니다.' : '산책 기록을 저장하지 못했어요. 다시 시도해 주세요.');
                    setCompanionDialogueOpen(false);
                    return;
                  }
                  if (startCompanion(dialogueNpc.id as NpcId)) {
                    setCompanionDialogueOpen(false);
                    playSfx('chime', arcadeState.soundEnabled);
                    setActionNotice(`${dialogueNpc.name}과 함께 마을을 걷기 시작했습니다.`);
                  } else setActionNotice('산책을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
                }}
              />
              ) : null}
              {companionId === dialogueNpc.id ? (
                <SeniorButton testID="btn-claim-daily-walk" label={walkClaimAvailable ? '오늘의 산책 마치기 (유대 +15)' : '오늘 산책 기록 완료 ✔'} variant={walkClaimAvailable ? 'primary' : 'secondary'} disabled={!walkClaimAvailable} onPress={handleClaimDailyWalk} />
              ) : null}
              {BOND_EPISODES.filter((episode) => episode.npcId === dialogueNpc.id).map((episode) => (
                <SeniorButton
                  key={episode.id}
                  testID={`bond-episode-${episode.id}`}
                  label={`${episode.title} · 유대 ${episode.threshold}${getBond(bonds, episode.npcId).scenesSeen.includes(episode.id) ? ' ✔' : ''}`}
                  disabled={getBond(bonds, episode.npcId).points < episode.threshold}
                  variant="secondary"
                  onPress={() => setEpisodeId(episode.id)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
        {!watchingScenery && (
          <View pointerEvents="box-none" style={hud.controlsRow}>
            {directAction && canChoose ? (
              <SeniorButton testID="btn-world-action-more" label="다른 활동" variant="secondary"
                fullWidth={false} onPress={chooseAction} />
            ) : null}
            <Pressable
              testID="btn-world-action"
              pointerEvents={worldAction || canChoose ? 'auto' : 'none'}
              accessibilityRole="button"
              accessibilityLabel={worldAction ? worldAction.label.replace(/\s+/g, ' ') : canChoose
                ? `활동 ${availableActions.length}가지 선택: ${choices.map((item) => item.label.replace(/\s+/g, ' ')).join(', ')}`
                : '주변에 할 일이 없습니다'}
              disabled={!worldAction && !canChoose}
              onPress={worldAction ? () => runWorldAction(worldAction) : canChoose ? chooseAction : undefined}
              style={({ pressed }) => [hud.actionBtn, !worldAction && !canChoose && hud.actionBtnIdle, pressed && hud.actionBtnPressed]}>
              <AppText variant="bodyStrong" style={hud.actionText}>{worldAction?.label ?? (canChoose ? '활동 선택' : '둘러보기')}</AppText>
            </Pressable>
          </View>
        )}
      </View>

      <Minimap map={map} player={state.playerPos} visible={minimapOpen} companionId={companionId} reduceMotion={reduceMotion}
        route={route} guidance={guidance && guidanceText ? { name: guidance.destination.name, text: guidanceText } : null}
        onStartGuidance={(target) => startGuidance({ mapId: map.id, destination: target })} onStopGuidance={() => setGuidance(null)}
        onClose={() => setMinimapOpen(false)} />
      <BusSheet from={state.mapId} visible={busOpen} reduceMotion={reduceMotion} hasCompanion={Boolean(companionId)}
        guidedDestination={busTarget?.id} onClose={() => setBusOpen(false)} onTravel={handleTravel} />

      {/* 가방·메뉴 바텀시트 */}
      <Modal visible={sheet !== null} transparent animationType={slideTransition} onRequestClose={closeSheet}>
        <View style={hud.sheetBackdrop}>
          <View accessibilityViewIsModal style={[hud.sheet, { maxHeight: viewportHeight * 0.86, paddingBottom: insets.bottom + Spacing.md }]}>
            <View style={hud.sheetHeader}>
              <AppText variant="sectionTitle" accessibilityRole="header" style={{ color: '#182620', flexShrink: 1 }}>{sheet === 'menu' ? '마을 메뉴' : sheet === 'letter' ? '청솔마을의 느린 편지' : '나들이 가방'}</AppText>
              <Pressable testID="btn-close-sheet" accessibilityRole="button" accessibilityLabel="닫기" onPress={closeSheet} style={hud.sheetClose}>
                <AppText variant="bodyStrong" style={{ color: '#182620' }}>닫기</AppText>
              </Pressable>
            </View>
            {sheet === 'journal' ? (
              <View accessibilityRole="tablist" style={[hud.journalTabs, wrapJournalTabs && hud.journalTabsWrapped]}>
                {JOURNAL_TABS.map(({ id, label }) => (
                  <SeniorButton key={id} testID={`journal-tab-${id}`} label={label} fullWidth={false}
                    style={wrapJournalTabs ? hud.journalTabWrapped : hud.journalTab}
                    accessibilityRole="tab" accessibilityState={{ selected: journalTab === id }}
                    variant={journalTab === id ? 'primary' : 'secondary'} onPress={() => selectJournalTab(id)} />
                ))}
              </View>
            ) : null}
            <ScrollView key={sheet} ref={sheet === 'journal' ? journalScroll : undefined} contentContainerStyle={{ gap: Spacing.md, paddingBottom: Spacing.lg }}>
              {sheet === 'menu' ? (
                <>
                  <SeniorButton testID="btn-open-master-hall" label="명인전당 가기 ▶" variant="accent" onPress={() => { setSheet(null); router.push('/me' as Href); }} />
                  {companionId ? (
                    <View style={hud.quickSettings}>
                      <AppText variant="sectionTitle" style={hud.settingsTitle}>{NPC_DISPLAY[companionId].name}와 산책 중</AppText>
                      <AppText variant="caption" style={hud.settingsTitle}>마을 어디에서든 오늘의 산책을 기록하거나 동행을 마칠 수 있어요.</AppText>
                      <SeniorButton testID="btn-menu-talk-companion" label="동행과 이야기하기" variant="secondary"
                        onPress={() => { activities.cancel(); setSheet(null); setOpenedNpcId(null); setCompanionLineIndex(0); setCompanionDialogueOpen(true); }} />
                      <SeniorButton testID="btn-menu-claim-walk" label={walkClaimAvailable ? '오늘의 산책 기록하기' : '오늘 산책 기록 완료 ✔'} variant={walkClaimAvailable ? 'primary' : 'secondary'} disabled={!walkClaimAvailable}
                        onPress={() => { setSheet(null); handleClaimDailyWalk(); }} />
                      <SeniorButton testID="btn-menu-end-walk" label="인사하고 동행 마치기" variant="secondary"
                        onPress={() => {
                          setSheet(null);
                          setCompanionDialogueOpen(false);
                          setActionNotice(stopCompanion() ? '산책을 마치고 인사를 나눴습니다.' : '산책 기록을 저장하지 못했어요. 다시 시도해 주세요.');
                        }} />
                    </View>
                  ) : null}
                  <View style={hud.quickSettings}>
                    <AppText variant="sectionTitle" style={hud.settingsTitle}>편안한 화면 설정</AppText>
                    <ArcadeSaveNotice />
                    <QuickSetting label="큰 글씨" value={largeTextEnabled} onChange={toggleLargeText} />
                    <QuickSetting label="효과음과 배경 음악" value={arcadeState.soundEnabled} onChange={toggleSound} />
                    <QuickSetting label="진동" value={arcadeState.hapticEnabled} onChange={toggleHaptic} />
                    <QuickSetting label="화면 움직임 줄이기" value={arcadeState.reduceMotion} onChange={toggleReduceMotion} />
                    <AppText variant="caption" style={hud.settingsTitle}>기기의 움직임 줄이기 설정도 함께 적용됩니다.</AppText>
                  </View>
                  <IdlePanel />
                </>
              ) : sheet === 'journal' ? (
                <>
                  {journalTab === 'outing' ? (
                    <>
                      <SeniorButton testID="slow-letter-journal" label={letter.phase === 'reply' ? '느린 편지 · 답장 읽기'
                        : letter.phase === 'complete' ? '느린 편지 · 다시 읽기' : '청솔마을의 느린 편지'} variant="secondary"
                        leftAccessory={<Image source={LETTER_ENVELOPE} style={{ width: 32, height: 32 }} accessible={false} />}
                        onPress={() => openLetter(true)} />
                      <View style={[styles.morningRoutineCard, stackRoutine && { flexDirection: 'column' }]}>
                        <View style={stackRoutine ? undefined : { flex: 1 }}>
                          <SeniorButton testID="btn-morning-gym" label={state.stats.dailyMorningGymDone ? '체조 완료 ✔' : '아침 체조하기'}
                            variant={state.stats.dailyMorningGymDone ? 'secondary' : 'primary'} onPress={() => { setSheet(null); handleMorningGym(); }} />
                        </View>
                        <View style={stackRoutine ? undefined : { flex: 1 }}>
                          <SeniorButton testID="btn-take-meds" label={state.stats.dailyMedicationTaken ? '약 복용 완료 ✔' : '혈압약 복용하기'}
                            variant={state.stats.dailyMedicationTaken ? 'secondary' : 'accent'} onPress={() => { setSheet(null); handleTakeMedication(); }} />
                        </View>
                      </View>
                      <SeniorButton testID="postcard-shortcut" label="마을 엽서 모으기" variant="secondary" onPress={() => selectJournalTab('album')} />
                      <OutingPanel nowMs={activities.nowMs} onGuide={startGuidance} />
                    </>
                  ) : null}
                  {journalTab === 'dex' ? <DexPanel nowMs={activities.nowMs} onGuide={startGuidance} /> : null}
                  {journalTab === 'album' ? <>
                    <PostcardAlbum onPlay={route => { setSheet(null); enterPlace(route); }} />
                    <AlbumPanel onGuide={startGuidance} />
                  </> : null}
                  {journalTab === 'diary' ? <JournalPanel onNotice={setActionNotice} /> : null}
                  {journalTab === 'outing' && saveProtection === 'ready' ? <HomeBannerAd /> : null}
                </>
              ) : sheet === 'letter' ? (
                <SlowLetterPanel letter={letter} onUpdate={updateLetterFromSheet} onGuide={guideLetter}
                  onRetry={retrySaveProtection} saveReady={saveProtection === 'ready'} />
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function QuickSetting({ label, value, onChange }: { label: string; value: boolean; onChange: () => void }) {
  return (
    <View style={hud.settingRow}>
      <AppText variant="bodyStrong" style={hud.settingLabel}>{label}</AppText>
      <Switch accessibilityLabel={label} hitSlop={10} value={value} onValueChange={onChange} />
    </View>
  );
}

function HudButton({ testID, icon, iconSize, label, onPress, wide }: { testID: string; icon: number; iconSize: number; label: string; onPress: () => void; wide: boolean }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[hud.hudButton, wide && hud.wideHudButton]}>
      <Image source={icon} style={{ width: iconSize, height: iconSize }} contentFit="contain" />
      <AppText variant="caption" style={hud.hudLabel}>{label}</AppText>
    </Pressable>
  );
}
