import { Image } from 'expo-image';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { PixelRadius } from '@/components/game/pixel-theme';
import { useArcade } from '@/arcade/arcade-store';
import { playSfx } from '@/audio/sound-manager';
import { AppText, SeniorButton } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';
import { todayKey } from '@/rpg/daily-reset';
import { FARM_PLOTS, getVillageTile } from '@/rpg/rpg-logic';
import { getMap, regionName, type MapId } from '@/world/maps';
import { POSTCARDS, type PlayerPose } from '@/rpg/rpg-sprites';
import { useRpg } from '@/rpg/rpg-store';
import { letterRevision, type LetterEvent, type LetterOutcome } from '@/rpg/slow-letter';

import {
  canRest,
  CROPS,
  type CropId,
  cropRemainingMs,
  cropStage,
  DIARY_MAX_CHARS,
  FISH,
  type FishId,
  type FishingWater,
  type GardenPlot,
  gainItem,
  harvestPlot,
  houseComfort,
  isForaged,
  markForaged,
  markRested,
  plantCrop,
  recordCatch,
  REST_VITALITY,
  REST_WARMTH,
  takePhoto,
  waterPlot,
  writeDiary,
} from './life';
import { FORAGE, forageSpawns, photoSpotAt, type ForageSpawn, type PhotoSpot } from './explore';
import { gardenActionId } from './hud/walking-destinations';
import { withObjectParticle } from './josa';
import { GardenPanel } from './panels/garden-panel';
import { canFishAt, fishingWaterForMap } from './play/fishing';
import { FishingPanel } from './play/fishing-panel';
import { ForagePanel, type ForageCollectResult } from './play/forage-panel';
import type { CatchResult } from './play/use-fishing-game';
import { useSimplePlay } from './play/use-simple-play';
import { useWorldActive } from './use-world-active';

/** 작물이 자라는 모습이 화면에 반영되는 주기 */
const GROWTH_TICK_MS = 30_000;

const REST_SCENERY: Record<MapId, string> = {
  field: '나뭇잎 사이로 마을 길이 보입니다.',
  seaside: '파도가 모래밭에 닿았다가 천천히 물러갑니다.',
  mountain: '솔잎 사이로 바람이 지나갑니다.',
  market: '장터 한편에 앉아 느긋하게 숨을 돌려 보세요.',
};

type RestMode = 'panel' | 'diary' | 'scenery';
type RestReward = 'saved' | 'already' | 'retry';
const REST_STATUS: Record<RestReward, string> = {
  saved: '한숨 돌렸어요. 오늘의 휴식을 기록했어요.',
  already: '오늘은 이미 쉬는 시간을 기록했어요.',
  retry: '쉬기 보상을 저장하지 못했어요. 여기서 한 번 더 시도할 수 있어요.',
};

type Activity =
  | { kind: 'garden'; plot: number; notice: string | null }
  | { kind: 'fishing'; water: FishingWater; letterRevision: number | null }
  | { kind: 'forage'; spawn: ForageSpawn; day: string }
  | { kind: 'rest'; mode: RestMode; reward: RestReward; diaryNotice: string | null }
  | { kind: 'photo'; spot: PhotoSpot; isNew: boolean };

export interface WorldAction {
  id: string;
  label: string;
  run: () => void;
}

const letterActivity = (revision: number | null, outcome: LetterOutcome): Extract<LetterEvent, { kind: 'activity' }> | undefined =>
  revision === null ? undefined : { kind: 'activity', revision, outcome };

const isNextTo = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

const sameCrop = (current: GardenPlot | undefined, expected: GardenPlot) =>
  current?.cropId === expected.cropId && current?.plantedAtMs === expected.plantedAtMs;

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function neighborTypes(x: number, y: number, mapId: MapId): string[] {
  return NEIGHBORS.map(([dx, dy]) => getVillageTile(x + dx, y + dy, mapId).type);
}

/**
 * 서 있는 자리에 따라 텃밭·낚시·쉬기 행동을 고르고, 진행 중인 활동의 화면(오버레이)과 주인공 포즈를 돌려줍니다.
 */
export function useWorldActivities(onNotice: (text: string) => void, paused = false) {
  const { state, applyLife, updateSlowLetter } = useRpg();
  const { state: arcade, triggerHaptic } = useArcade();
  const worldActive = useWorldActive();
  const simplePlay = useSimplePlay();
  const active = worldActive && !paused;
  const { height } = useWindowDimensions();
  const [activity, setActivity] = useState<Activity | null>(null);
  const [celebration, setCelebration] = useState<{ sequence: number; visible: boolean; prop: 'wateringCan' | 'basket' | null; pose: PlayerPose | null }>({ sequence: 0, visible: false, prop: null, pose: null });
  const celebrate = (prop: 'wateringCan' | 'basket' | null = null, pose: PlayerPose | null = null) => setCelebration((current) => ({ sequence: current.sequence + 1, visible: true, prop, pose }));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [diaryText, setDiaryText] = useState('');
  const [diaryDraftDay, setDiaryDraftDay] = useState<string | null>(null);
  const savedDiaryText = diaryDraftDay ? state.life.diary.find((entry) => entry.day === diaryDraftDay)?.text ?? '' : '';
  const diaryChanged = diaryText.trim() !== '' && diaryText.trim() !== savedDiaryText;

  useEffect(() => {
    if (!worldActive) return;
    const refresh = setTimeout(() => setNowMs(Date.now()), 0);
    const timer = setInterval(() => setNowMs(Date.now()), GROWTH_TICK_MS);
    return () => {
      clearTimeout(refresh);
      clearInterval(timer);
    };
  }, [worldActive]);

  // 마을이 가려지면 축하 연출을 거두고, 돌아오면 시각을 새로 읽습니다. (낚시 시간은 낚시 창이 active를 보고 스스로 멈춥니다.)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (active) setNowMs(Date.now());
      else setCelebration((current) => ({ ...current, visible: false }));
    }, 0);
    return () => clearTimeout(timer);
  }, [active]);

  const pos = state.playerPos;
  const today = todayKey();
  const mapId = state.mapId;
  // 텃밭은 청솔 들녘에만 있습니다.
  const plotIndexes = mapId === 'field' ? FARM_PLOTS.flatMap((spot, index) => isNextTo(spot, pos) ? [index] : []) : [];
  const around = neighborTypes(pos.x, pos.y, mapId);
  // 지도 종류와 상관없이 선착장이거나 물 타일 옆이면 낚시할 수 있습니다.
  const atWaterside = canFishAt(getVillageTile(pos.x, pos.y, mapId).type, around);
  const pavilion = getMap(mapId).buildings.find((building) => building.id === 'pavilion');
  const atRestSpot = around.includes('bench') || (pavilion?.door.x === pos.x && pavilion?.door.y === pos.y);
  const gardenPlot = activity?.kind === 'garden' ? state.life.garden[activity.plot] : null;
  useEffect(() => {
    if (!active || !gardenPlot || cropRemainingMs(gardenPlot, nowMs) === 0) return;
    const wait = cropRemainingMs(gardenPlot, Date.now());
    if (wait >= GROWTH_TICK_MS) return;
    const timer = setTimeout(() => setNowMs(Date.now()), Math.max(1, wait));
    return () => clearTimeout(timer);
  }, [active, gardenPlot, nowMs]);

  const openGarden = (plot: number, now: number, notice: string | null = null) => {
    setNowMs(now);
    setActivity({ kind: 'garden', plot, notice });
  };

  const plantInGarden = (plot: number, cropId: CropId, now: number) => {
    const name = CROPS[cropId].name;
    const planted = applyLife(({ life }) => {
      const next = plantCrop(life, plot, cropId, now);
      return next && { life: next, letterEvent: letterActivity(letterRevision(state.slowLetter, 'garden'), { activity: 'garden', crop: cropId }) };
    });
    if (!planted) {
      openGarden(plot, now, '씨앗을 심지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return;
    }
    celebrate('basket');
    playSfx('tileMatch', arcade.soundEnabled);
    triggerHaptic('light');
    openGarden(plot, now, `${name} 씨앗을 심었어요.`);
  };

  const harvestGarden = (plot: number, expected: GardenPlot, now: number) => {
    const { cropId } = expected;
    if (!cropId) return;
    let discovered = false;
    const harvested = applyLife(({ life }) => {
      if (!sameCrop(life.garden[plot], expected)) return null;
      const harvest = harvestPlot(life, plot, now);
      if (!harvest) return null;
      const gained = gainItem(harvest.life, harvest.cropId);
      discovered = gained.isNew;
      return { life: gained.life, acorns: harvest.acorns, warmth: 2,
        letterEvent: letterActivity(letterRevision(state.slowLetter, 'garden'), { activity: 'garden', crop: cropId }) };
    });
    if (!harvested) {
      openGarden(plot, now, '수확을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return;
    }
    celebrate('basket', 'harvest');
    playSfx('chime', arcade.soundEnabled);
    triggerHaptic('light');
    const crop = CROPS[cropId];
    openGarden(plot, now, `${withObjectParticle(crop.name)} 수확했어요! 도토리 +${crop.acorns}${discovered ? ' · 도감에 새로 등록' : ''}`);
  };

  const waterGarden = (plot: number, expected: GardenPlot, now: number) => {
    const { cropId } = expected;
    if (!cropId) return;
    const day = todayKey(new Date(now));
    let remaining = 0;
    let readyToHarvest = false;
    const watered = applyLife(({ life }) => {
      const current = life.garden[plot];
      if (!sameCrop(current, expected)) return null;
      readyToHarvest = cropStage(current, now) === 2;
      const next = waterPlot(life, plot, day, now);
      if (!next) return null;
      remaining = cropRemainingMs(next.garden[plot], now);
      return { life: next, letterEvent: letterActivity(letterRevision(state.slowLetter, 'garden'), { activity: 'garden', crop: cropId }) };
    });
    const { name } = CROPS[cropId];
    if (!watered) {
      openGarden(plot, now, readyToHarvest ? `다 자란 ${withObjectParticle(name)} 수확해 보세요.` : '물을 주지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return;
    }
    celebrate('wateringCan', 'watering');
    playSfx('tileMatch', arcade.soundEnabled);
    triggerHaptic('light');
    openGarden(plot, now, remaining === 0 ? `${name}에 물을 줬어요. 이제 수확할 수 있어요.` : `${name}에 물을 줬어요.`);
  };

  const gardenAction = (plotIndex: number): WorldAction => {
    const plotLabel = plotIndexes.length > 1 ? `${plotIndex + 1}번 밭 · ` : '';
    const id = gardenActionId(FARM_PLOTS[plotIndex]);
    const plot = state.life.garden[plotIndex];
    if (!plot?.cropId) return { id, label: `${plotLabel}씨앗 심기`, run: () => openGarden(plotIndex, Date.now()) };
    if (cropStage(plot, nowMs) === 2) {
      return { id, label: `${plotLabel}${CROPS[plot.cropId].name} 수확하기`, run: () => harvestGarden(plotIndex, plot, Date.now()) };
    }
    if (plot.wateredDay !== today) return { id, label: `${plotLabel}물 주기`, run: () => waterGarden(plotIndex, plot, Date.now()) };
    return { id, label: `${plotLabel}텃밭 살피기`, run: () => openGarden(plotIndex, Date.now()) };
  };

  const fishingAction = (): WorldAction | null =>
    atWaterside ? { id: 'fishing', label: '낚싯대 던지기', run: () => setActivity({
      kind: 'fishing', water: fishingWaterForMap(mapId), letterRevision: letterRevision(state.slowLetter, 'fishing'),
    }) } : null;

  const recordRest = (day: string): RestReward => {
    if (!canRest(state.life, day)) return 'already';
    let alreadyRested = false;
    const saved = applyLife(({ life }) => {
      alreadyRested = !canRest(life, day);
      return alreadyRested ? null : { life: markRested(life, day), vitality: REST_VITALITY, warmth: REST_WARMTH + houseComfort(life) };
    });
    if (!saved) return alreadyRested ? 'already' : 'retry';
    celebrate();
    playSfx('chime', arcade.soundEnabled);
    triggerHaptic('light');
    return 'saved';
  };

  const restAction = (): WorldAction | null =>
    atRestSpot
      ? {
          id: 'rest',
          label: '앉아 쉬기',
          run: () => {
            const reward = recordRest(todayKey());
            onNotice('');
            setActivity({ kind: 'rest', mode: 'panel', reward, diaryNotice: null });
          },
        }
      : null;

  const forageHere = forageSpawns(getMap(mapId), today).filter(
    (spawn) => Math.abs(spawn.x - pos.x) + Math.abs(spawn.y - pos.y) <= 1 && !isForaged(state.life, today, `${mapId}:${spawn.key}`),
  );
  const forageAction = (spawn: ForageSpawn): WorldAction => {
    const direction = spawn.x < pos.x ? '왼쪽' : spawn.x > pos.x ? '오른쪽' : spawn.y < pos.y ? '위쪽' : spawn.y > pos.y ? '아래쪽' : '발밑';
    return {
      id: `forage-${spawn.key}`,
      label: `${mapId === 'seaside' ? '모래밭 살피기' : '풀숲 헤치기'}${forageHere.length > 1 ? ` · ${direction}` : ''}`,
      run: () => {
        if (todayKey() !== today) {
          setNowMs(Date.now());
          onNotice('새로운 하루의 채집물을 살펴봐 주세요.');
          return;
        }
        setActivity({ kind: 'forage', spawn, day: today });
      },
    };
  };
  /** 풀숲에서 찾은 채집물(과 도토리 더미)을 저장합니다. 실패하면 창에서 다시 담을 수 있습니다. */
  const collectForage = (spawn: ForageSpawn, day: string, bonusAcorns: number): ForageCollectResult => {
    if (todayKey() !== day) {
      setNowMs(Date.now());
      setActivity(null);
      onNotice('새로운 하루의 채집물을 살펴봐 주세요.');
      return { saved: false };
    }
    const info = FORAGE[spawn.itemId];
    let isNew = false;
    const done = applyLife(({ life }) => {
      const marked = markForaged(life, day, `${mapId}:${spawn.key}`);
      if (!marked) return null;
      const gained = gainItem(marked, spawn.itemId);
      isNew = gained.isNew;
      return { life: gained.life, acorns: info.acorns + bonusAcorns };
    });
    if (!done) return { saved: false };
    celebrate('basket', 'harvest');
    playSfx('chime', arcade.soundEnabled);
    triggerHaptic('light');
    return { saved: true, isNew, acorns: info.acorns + bonusAcorns };
  };

  const spot = photoSpotAt(mapId, pos.x, pos.y);
  const photoAction = (): WorldAction | null =>
    spot
      ? {
          id: `photo-${spot.id}`,
          label: '사진 찍기',
          run: () => {
            const actionDay = todayKey();
            let isNew = false;
            if (!applyLife(({ life }) => {
              const taken = takePhoto(life, spot.id, actionDay);
              isNew = taken.isNew;
              return { life: taken.life, warmth: taken.isNew ? 2 : 0 };
            })) {
              onNotice('사진을 저장하지 못했어요. 잠시 뒤 다시 찍어 주세요.');
              return;
            }
            celebrate();
            playSfx('chime', arcade.soundEnabled);
            triggerHaptic('light');
            setActivity({ kind: 'photo', spot, isNew });
          },
        }
      : null;

  const actions = activity ? [] : [...forageHere.map(forageAction), photoAction(), ...plotIndexes.map(gardenAction), fishingAction(), restAction()]
    .filter((candidate): candidate is WorldAction => candidate !== null);
  const action = actions[0] ?? null;

  /** 낚아 올린 물고기를 저장합니다. 실패하면 낚시 창에서 다시 담을 수 있습니다. */
  const landFish = (fishId: FishId, revision: number | null): CatchResult => {
    const fish = FISH.find((candidate) => candidate.id === fishId);
    if (!fish) return { saved: false, isNew: false };
    let isNew = false;
    if (!applyLife(({ life }) => {
      const gained = gainItem(life, fish.id);
      isNew = gained.isNew;
      return { life: recordCatch(gained.life, fish.id), acorns: fish.acorns, warmth: 1,
        letterEvent: letterActivity(revision, { activity: 'fishing', fish: fish.id }) };
    })) {
      onNotice('저장이 잠시 막혀 있어요. 잠시 뒤 다시 담아 주세요.');
      return { saved: false, isNew: false };
    }
    celebrate();
    playSfx('chime', arcade.soundEnabled);
    triggerHaptic('light');
    return { saved: true, isNew };
  };

  const setRestMode = useCallback((mode: RestMode, diaryNotice: string | null = null) => {
    setActivity((current) => current?.kind === 'rest' ? { ...current, mode, diaryNotice } : current);
  }, []);
  const showRestPanel = useCallback(() => setRestMode('panel'), [setRestMode]);
  const watchingScenery = activity?.kind === 'rest' && activity.mode === 'scenery';
  const viewScenery = () => {
    setRestMode('scenery');
    setCelebration((current) => current.visible ? { ...current, visible: false } : current);
  };

  const retryRest = () => {
    const reward = recordRest(todayKey());
    setActivity((current) => current?.kind === 'rest' ? { ...current, reward } : current);
  };
  const openDiary = () => {
    const day = todayKey();
    if (diaryDraftDay !== day && !diaryChanged) {
      setDiaryDraftDay(day);
      setDiaryText(state.life.diary.find((entry) => entry.day === day)?.text ?? '');
    }
    setRestMode('diary');
  };

  const saveDiary = () => {
    const day = diaryDraftDay ?? todayKey();
    if (applyLife(({ life }) => {
      const written = writeDiary(life, day, diaryText);
      return written && { life: written };
    })) {
      setRestMode('panel', '한 마디를 일지에 적었어요.');
    } else setRestMode('diary', '일지를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  };

  const closeActivity = () => setActivity(null);
  const overlay = !activity ? null : activity.kind === 'fishing' ? (
    <FishingPanel active={active} simple={simplePlay} water={activity.water}
      onLand={(fish) => landFish(fish, activity.letterRevision)}
      onUnsuccessful={activity.letterRevision !== null && letterRevision(state.slowLetter, 'fishing') === activity.letterRevision
        ? () => updateSlowLetter({ kind: 'activity', revision: activity.letterRevision!, outcome: { activity: 'fishing', fish: null } })
        : undefined}
      onNotice={onNotice} onClose={closeActivity} />
  ) : activity.kind === 'forage' ? (
    <ForagePanel itemId={activity.spawn.itemId} itemName={FORAGE[activity.spawn.itemId].name} active={active} simple={simplePlay}
      beach={mapId === 'seaside'}
      onCollect={(bonusAcorns) => collectForage(activity.spawn, activity.day, bonusAcorns)} onClose={closeActivity} />
  ) : activity.kind === 'garden' ? (
    <View style={[styles.panel, { maxHeight: height * 0.5 }]} testID="activity-garden">
      <ScrollView key={gardenPlot?.cropId ? 'crop' : 'seeds'} style={styles.panelBody}
        contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
        <GardenPanel plotIndex={activity.plot} plot={state.life.garden[activity.plot]} nowMs={nowMs} notice={activity.notice}
          onPlant={(id) => plantInGarden(activity.plot, id, Date.now())}
          onWater={() => waterGarden(activity.plot, state.life.garden[activity.plot], Date.now())}
          onHarvest={() => harvestGarden(activity.plot, state.life.garden[activity.plot], Date.now())} />
      </ScrollView>
      <View style={styles.panelFooter}>
        <SeniorButton testID="btn-end-activity" label="텃밭 닫기" variant="secondary" onPress={closeActivity} />
      </View>
    </View>
  ) : activity.kind === 'rest' && activity.mode === 'scenery' ? (
    <View style={styles.sceneryFooter} testID="rest-scenery">
      <SeniorButton testID="btn-rest-scenery-back" label="쉬는 화면으로 돌아가기" variant="secondary" onPress={showRestPanel} />
    </View>
  ) : (
    <View style={[styles.panel, { maxHeight: height * 0.5 }]} testID={`activity-${activity.kind}`}>
      <ScrollView style={styles.panelBody} contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
        {activity.kind === 'photo' ? (
          <>
            <Image source={POSTCARDS[activity.spot.id]} style={styles.postcard} contentFit="cover" accessibilityLabel={`${activity.spot.name} 사진`} />
            <AppText variant="sectionTitle" style={styles.title}>{activity.spot.name}</AppText>
            <AppText variant="body" style={styles.body}>
              {activity.spot.caption} {activity.isNew ? '앨범에 새 사진을 붙였어요.' : '앨범 사진을 오늘 날짜로 바꿨어요.'}
            </AppText>
          </>
        ) : (
          <>
            <AppText variant="sectionTitle" style={styles.title}>잠시 쉬어 가요</AppText>
            {activity.diaryNotice ? (
              <AppText variant="bodyStrong" style={styles.body} accessibilityLiveRegion="polite">{activity.diaryNotice}</AppText>
            ) : null}
            {activity.mode === 'diary' ? (
              <>
                {diaryDraftDay ? <AppText variant="bodyStrong" style={styles.body}>{diaryDraftDay}의 일지</AppText> : null}
                {diaryDraftDay && diaryDraftDay !== today ? (
                  <AppText variant="caption" style={styles.body}>전에 쓰던 일지예요. 적기 시작한 날짜에 저장합니다.</AppText>
                ) : null}
                <TextInput
                  testID="diary-input"
                  value={diaryText}
                  onChangeText={setDiaryText}
                  maxLength={DIARY_MAX_CHARS}
                  placeholder="예: 이장님과 마을 한 바퀴 걸었다"
                  placeholderTextColor="#7A6A55"
                  style={styles.input}
                  accessibilityLabel="일지에 남길 한 마디"
                  multiline
                />
                <SeniorButton testID="btn-save-diary" label="일지에 적기" variant="primary" disabled={!diaryChanged} onPress={saveDiary} />
                <SeniorButton label="일지 접기" variant="secondary" onPress={showRestPanel} />
              </>
            ) : (
              <>
                <View style={styles.restCard}>
                  <AppText variant="bodyStrong" style={styles.body}>{regionName(mapId, pos.x, pos.y)}</AppText>
                  <AppText variant="body" style={styles.body}>{REST_SCENERY[mapId]}</AppText>
                  <AppText variant="caption" style={styles.body} accessibilityLiveRegion="polite">{REST_STATUS[activity.reward]}</AppText>
                </View>
                {activity.reward === 'retry'
                  ? <SeniorButton testID="btn-rest-retry" label="휴식 기록 다시 저장" variant="secondary" onPress={retryRest} />
                  : null}
                <SeniorButton testID="btn-rest-scenery" label="풍경만 보기" variant="primary" onPress={viewScenery} />
                <SeniorButton testID="btn-open-diary" label={diaryChanged ? '쓰던 일지 이어 쓰기' : '일지 펴기'}
                  variant="secondary" onPress={openDiary} />
              </>
            )}
          </>
        )}
      </ScrollView>
      <View style={styles.panelFooter}>
        <SeniorButton testID="btn-end-activity" label={activity.kind === 'rest' ? '일어나기' : '닫기'} variant="secondary" onPress={closeActivity} />
      </View>
    </View>
  );

  const pose: PlayerPose | null = activity?.kind === 'rest' ? 'sit' : activity?.kind === 'fishing' ? 'fish' : activity?.kind === 'forage' ? 'harvest' : activity?.kind === 'photo' ? 'photo' : celebration.visible ? celebration.pose : null;

  // 놀이 창(낚시·풀숲 헤치기)이 열려 있는 동안에는 걷기로 취소되지 않게 화면이 조이스틱을 끕니다.
  const playing = activity?.kind === 'fishing' || activity?.kind === 'forage';
  const cancel = useCallback(() => {
    setActivity(null);
    setCelebration((current) => current.visible ? { ...current, visible: false } : current);
  }, []);

  return { action, actions, overlay, pose, nowMs, active, playing, resting: activity?.kind === 'rest', watchingScenery, showRestPanel,
    fishingWater: activity?.kind === 'fishing' ? activity.water : null,
    celebration: celebration.visible ? celebration.sequence : null,
    celebrationProp: celebration.visible ? celebration.prop : null,
    finishCelebration: (key: number) => setCelebration((current) => current.sequence === key ? { ...current, visible: false } : current),
    cancel };
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: PixelRadius,
    backgroundColor: 'rgba(252, 249, 242, 0.97)',
    borderWidth: 3,
    borderColor: '#8A5A2B',
  },
  panelContent: { gap: Spacing.sm, padding: Spacing.md },
  panelBody: { flexShrink: 1, flexGrow: 0 },
  panelFooter: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  restCard: { padding: Spacing.sm, gap: Spacing.xs, backgroundColor: '#F7EFDC', borderColor: '#A87B4F', borderWidth: 1, borderRadius: PixelRadius },
  sceneryFooter: { alignSelf: 'center', width: '100%', maxWidth: 300 },
  title: { flex: 1, color: '#182620', fontFamily: FontWeights.strong },
  body: { color: '#24382B' },
  postcard: { width: '100%', aspectRatio: 4 / 3, borderRadius: PixelRadius, borderWidth: 2, borderColor: '#8A5A2B' },
  input: {
    minHeight: 80,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: PixelRadius,
    borderWidth: 2,
    borderColor: '#B89A7A',
    backgroundColor: '#FFFFFF',
    color: '#182620',
    fontSize: 18,
    textAlignVertical: 'top',
  },
});
