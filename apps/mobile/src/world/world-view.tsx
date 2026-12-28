import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withTiming,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { useArcade } from '@/arcade/arcade-store';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { useAppState } from '@/hooks/use-app-state';
import { FARM_PLOTS } from '@/rpg/rpg-logic';
import {
  BUILDING_SPRITES,
  CROP_SPRITES,
  LIFE_PROP_SPRITES,
  PLAYER_POSE_SPRITES,
  playerSpriteForTier,
  playerTierForCp,
  type PlayerPose,
} from '@/rpg/rpg-sprites';
import { useRpg } from '@/rpg/rpg-store';

import { todayKey } from '@/rpg/daily-reset';

import { forageSpawns, PHOTO_SPOTS, type ForageSpawn } from './explore';
import type { TilePoint } from './hud/walking-route';
import { STOPPED_JOYSTICK } from './joystick-direction';
import { fishingMarkers } from './play/fishing-spots';
import { PLAY_SPRITES } from './play/play-sprites';
import { cropStage, type GardenPlot, type LifeState } from './life';
import type { MapBuilding, MapDef, MapId } from './maps/map-types';
import { buildPassGrid, isWalkable, mapHeight, mapWidth } from './maps/tiles';
import { boundaryAhead, cameraOrigin, CHUNK_TILES, chunkBoundsForViewport, facingFor, isNearVisibleChunks, isRectNearVisibleChunks, nextWalkStrength, stepMotion, type BoundaryMarker, type Facing, type PassGrid } from './movement/motion';
import { MapBoundaryChunk, MapChunk, TILE_DP } from './render/map-chunk';
import { VillagePeople } from './render/village-people';
import { LanternLights } from './render/lantern-lights';
import { useVillageClock } from './village-clock-context';
import { villageLighting } from './time-of-day';
import { useWorldActive } from './use-world-active';

const PLAYER_SPRITE_DP = 88;
/** 칸 중심(타일 좌표 x.5)에서 스프라이트 왼쪽 위까지 */
const PLAYER_ANCHOR_X = PLAYER_SPRITE_DP / 2;
const PLAYER_ANCHOR_Y = PLAYER_SPRITE_DP - TILE_DP * 0.4;
const WALK_FRAME_MS = 130;
/** 채집 풀숲이 좌우로 흔들리는 폭(도) */
const FORAGE_SWAY_DEG = 5;
const FORAGE_SWAY_RANGE = 4;
const BOUNDARY_HAPTIC_GAP_MS = 1200;
const CONTACT_WIDTH = TILE_DP - 10;
const CONTACT_HEIGHT = 8;
const ROUTE_PREVIEW_TILES = 5;
/** 카메라 주변에 그려 둘 청크 반경 (가로·세로) */
const FOCUS_MS = 300;

export interface WorldViewProps {
  map: MapDef;
  /** 조이스틱 방향 (-1~1). UI 스레드에서 매 프레임 읽습니다. */
  joystick: SharedValue<TilePoint>;
  /** 실제 이동 입력을 처음 읽을 때 대화와 생활 활동을 닫습니다. */
  onMovementStart?: () => void;
  /** 발밑 칸이 바뀔 때 (JS 스레드) */
  onTileChange: (x: number, y: number, sourceMapId: MapId, sourceRevision: number) => void;
  /** UI 스레드에서 마지막 좌표를 확인한 뒤 저장합니다. */
  onMovementEnd: (x: number, y: number, sourceMapId: MapId, sourceRevision: number) => void;
  pose?: PlayerPose | null;
  celebration?: number | null;
  celebrationProp?: 'wateringCan' | 'basket' | null;
  onCelebrationDone?: (key: number) => void;
  nowMs: number;
  /** 마을 위에 모달이 열려 있으면 배경 움직임을 멈춥니다. */
  paused?: boolean;
  /** 쉼터에서 풍경만 볼 때는 이동과 안내 표식을 끄고 주변은 그대로 움직입니다. */
  sceneryOnly?: boolean;
  /** 주인공을 화면 세로 어디에 둘지 (0 위 ~ 1 아래) */
  focusY?: number;
  route?: readonly TilePoint[] | null;
}

/**
 * 오픈월드 화면: 주인공은 UI 스레드에서 매 프레임 자유롭게 걷고, 카메라가 따라갑니다.
 * React 는 발밑 칸·방향·걷기 여부·청크가 바뀔 때만 다시 그립니다.
 */
export function WorldView({ map, joystick, onMovementStart, onTileChange, onMovementEnd, pose = null, celebration, celebrationProp, onCelebrationDone, nowMs, paused = false, sceneryOnly = false, focusY = 0.5, route = null }: WorldViewProps) {
  const { state, positionAnchor } = useRpg();
  const { state: arcadeState, triggerHaptic } = useArcade();
  const reduceMotion = useReduceMotion();
  const { largeTextEnabled } = useAppState();
  const markerFontSize = largeTextEnabled ? 17 : 15;
  const worldActive = useWorldActive();
  const active = worldActive && !paused;
  const movementActive = active && !sceneryOnly;
  const animateScenery = active && reduceMotion === false;
  const width = mapWidth(map);
  const height = mapHeight(map);
  const mapId = map.id;
  const grid = useMemo<PassGrid>(() => ({ cells: buildPassGrid(map), width, height }), [map, width, height]);
  const tile = state.playerPos;

  const position = useSharedValue({ x: tile.x + 0.5, y: tile.y + 0.5 });
  const world = useSharedValue({ grid, mapId, revision: positionAnchor.revision });
  const facingSv = useSharedValue<Facing>('down');
  const walkingSv = useSharedValue(false);
  const walkStrength = useSharedValue(0);
  const inputActive = useSharedValue(false);
  const touchingBoundary = useSharedValue(false);
  const lastBoundaryHapticAt = useSharedValue(-BOUNDARY_HAPTIC_GAP_MS);
  const boundaryTargetOpacity = useSharedValue(0);
  const boundaryOpacity = useSharedValue(0);
  const boundaryMarker = useSharedValue<BoundaryMarker>({ x: 0, y: 0, vertical: false });
  const breeze = useSharedValue(0);
  const viewW = useSharedValue(0);
  const viewH = useSharedValue(0);
  const focus = useSharedValue(focusY);

  const [walking, setWalking] = useState(false);
  const [facing, setFacing] = useState<Facing>('down');
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useEffect(() => {
    focus.set(reduceMotion === false ? withTiming(focusY, { duration: FOCUS_MS }) : focusY);
  }, [focus, focusY, reduceMotion]);

  useEffect(() => {
    if (animateScenery) {
      breeze.set(withRepeat(withTiming(1, { duration: 3000, easing: Easing.inOut(Easing.sin) }), -1, true));
    } else {
      cancelAnimation(breeze);
      breeze.set(0);
    }
    return () => cancelAnimation(breeze);
  }, [animateScenery, breeze]);

  // 일반 걸음은 UI 좌표를 그대로 둡니다. 명시적인 이동만 새 좌표와 격자를 함께 적용합니다.
  useEffect(() => {
    if (positionAnchor.mapId !== mapId) return;
    scheduleOnUI((anchor, nextGrid) => {
      'worklet';
      if (world.get().revision >= anchor.revision) return;
      world.set({ grid: nextGrid, mapId: anchor.mapId, revision: anchor.revision });
      position.set({ x: anchor.x + 0.5, y: anchor.y + 0.5 });
      joystick.set(STOPPED_JOYSTICK);
      walkStrength.set(0);
      inputActive.set(false);
      touchingBoundary.set(false);
      boundaryTargetOpacity.set(0);
      boundaryOpacity.set(0);
      if (walkingSv.get()) {
        walkingSv.set(false);
        scheduleOnRN(setWalking, false);
      }
    }, positionAnchor, grid);
  }, [positionAnchor, mapId, grid, world, position, joystick, walkStrength, inputActive, touchingBoundary, boundaryTargetOpacity, boundaryOpacity, walkingSv]);

  const showBoundary = useCallback((marker: BoundaryMarker | null, contact: boolean) => {
    'worklet';
    if (marker) {
      const previous = boundaryMarker.get();
      if (previous.x !== marker.x || previous.y !== marker.y || previous.vertical !== marker.vertical) {
        boundaryMarker.set(marker);
      }
    }
    const opacity = marker ? (contact ? 0.96 : 0.6) : 0;
    if (opacity !== boundaryTargetOpacity.get()) {
      boundaryTargetOpacity.set(opacity);
      boundaryOpacity.set(reduceMotion === false ? withTiming(opacity, { duration: marker ? 90 : 160 }) : opacity);
    }
  }, [boundaryMarker, boundaryOpacity, boundaryTargetOpacity, reduceMotion]);

  const reportMovementEnd = useCallback(() => {
    'worklet';
    if (!inputActive.get()) return;
    inputActive.set(false);
    const { x, y } = position.get();
    const { mapId: sourceMap, revision } = world.get();
    scheduleOnRN(onMovementEnd, Math.floor(x), Math.floor(y), sourceMap, revision);
  }, [inputActive, onMovementEnd, position, world]);

  // Reanimated는 함수가 바뀌면 프레임 콜백을 다시 등록합니다.
  const moveFrame = useCallback((frameInfo: FrameInfo) => {
    'worklet';
    const { x: vx, y: vy } = joystick.get();
    const hasInput = vx !== 0 || vy !== 0;
    if (!hasInput) {
      if (!inputActive.get()) return;
      walkStrength.set(0);
      reportMovementEnd();
      if (touchingBoundary.get()) touchingBoundary.set(false);
      showBoundary(null, false);
      if (walkingSv.get()) {
        walkingSv.set(false);
        scheduleOnRN(setWalking, false);
      }
      return;
    }
    if (!inputActive.get()) {
      inputActive.set(true);
      if (onMovementStart) scheduleOnRN(onMovementStart);
    }
    const dt = (frameInfo.timeSincePreviousFrame ?? 16) / 1000;
    const inputLength = Math.hypot(vx, vy);
    const previousStrength = walkStrength.get();
    const strength = nextWalkStrength(previousStrength, inputLength, dt);
    if (strength !== previousStrength) walkStrength.set(strength);
    const moveX = vx / inputLength * strength;
    const moveY = vy / inputLength * strength;
    const { x, y } = position.get();
    const { grid: activeGrid, mapId: sourceMap, revision } = world.get();
    const next = stepMotion(activeGrid, x, y, moveX, moveY, dt);
    const contact = next.contact !== null;
    showBoundary(next.contact ?? boundaryAhead(activeGrid, next.x, next.y, vx, vy), contact);
    if (contact !== touchingBoundary.get()) {
      touchingBoundary.set(contact);
      if (contact && frameInfo.timestamp - lastBoundaryHapticAt.get() >= BOUNDARY_HAPTIC_GAP_MS) {
        lastBoundaryHapticAt.set(frameInfo.timestamp);
        scheduleOnRN(triggerHaptic, 'light');
      }
    }
    const moving = Math.abs(next.x - x) + Math.abs(next.y - y) > 0.00001;
    if (moving !== walkingSv.get()) {
      walkingSv.set(moving);
      scheduleOnRN(setWalking, moving);
    }
    if (next.x !== x || next.y !== y) position.set({ x: next.x, y: next.y });
    const dir = facingFor(vx, vy, facingSv.get());
    if (dir && dir !== facingSv.get()) {
      facingSv.set(dir);
      scheduleOnRN(setFacing, dir);
    }
    const tx = Math.floor(next.x);
    const ty = Math.floor(next.y);
    if (tx !== Math.floor(x) || ty !== Math.floor(y)) {
      scheduleOnRN(onTileChange, tx, ty, sourceMap, revision);
    }
  }, [facingSv, inputActive, joystick, lastBoundaryHapticAt,
    onMovementStart, onTileChange, position, reportMovementEnd, showBoundary, touchingBoundary, triggerHaptic,
    walkingSv, walkStrength, world]);
  const frameCallback = useFrameCallback(moveFrame, false);

  const stopMovement = useCallback((stillMounted: boolean) => {
    'worklet';
    joystick.set(STOPPED_JOYSTICK);
    walkStrength.set(0);
    touchingBoundary.set(false);
    boundaryTargetOpacity.set(0);
    boundaryOpacity.set(0);
    reportMovementEnd();
    if (walkingSv.get()) {
      walkingSv.set(false);
      if (stillMounted) scheduleOnRN(setWalking, false);
    }
  }, [boundaryOpacity, boundaryTargetOpacity, joystick, reportMovementEnd, touchingBoundary, walkingSv, walkStrength]);

  useEffect(() => {
    frameCallback.setActive(movementActive);
    if (!movementActive) scheduleOnUI(stopMovement, true);
    return () => frameCallback.setActive(false);
  }, [movementActive, frameCallback, stopMovement]);

  useEffect(() => () => scheduleOnUI(stopMovement, false), [stopMovement]);

  const cameraStyle = useAnimatedStyle(() => {
    const { x, y } = position.get();
    const origin = cameraOrigin(x * TILE_DP, y * TILE_DP, viewW.get(), viewH.get(), width * TILE_DP, height * TILE_DP, focus.get());
    return { transform: [{ translateX: -origin.x }, { translateY: -origin.y }] };
  });

  const playerStyle = useAnimatedStyle(() => {
    const { x, y } = position.get();
    return { transform: [{ translateX: x * TILE_DP - PLAYER_ANCHOR_X }, { translateY: y * TILE_DP - PLAYER_ANCHOR_Y }] };
  });
  const boundaryStyle = useAnimatedStyle(() => {
    const marker = boundaryMarker.get();
    return {
      opacity: boundaryOpacity.get(),
      transform: [
        { translateX: marker.x * TILE_DP - CONTACT_WIDTH / 2 },
        { translateY: marker.y * TILE_DP - CONTACT_HEIGHT / 2 },
        { rotate: marker.vertical ? '90deg' : '0deg' },
      ],
    };
  });

  const bounds = chunkBoundsForViewport(tile.x, tile.y, viewport.width, viewport.height, TILE_DP, width, height);
  const chunks = useMemo(() => {
    const result: { cx: number; cy: number }[] = [];
    for (let cy = bounds.top; cy <= bounds.bottom; cy += 1) {
      for (let cx = bounds.left; cx <= bounds.right; cx += 1) result.push({ cx, cy });
    }
    return result;
  }, [bounds.left, bounds.right, bounds.top, bounds.bottom]);
  const visibleBuildings = useMemo(() => map.buildings.filter((building) =>
    isRectNearVisibleChunks(building.x, building.y - 1, building.width, building.height + 1, chunks)), [map, chunks]);

  const handleLayout = (event: LayoutChangeEvent) => {
    viewW.set(event.nativeEvent.layout.width);
    viewH.set(event.nativeEvent.layout.height);
    const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
    setViewport((current) => current.width === nextWidth && current.height === nextHeight ? current : { width: nextWidth, height: nextHeight });
  };

  return (
    <View testID="world-view" style={styles.viewport} onLayout={handleLayout} accessibilityLabel={`${map.name} 지도`}>
      <Animated.View style={[styles.mapLayer, { width: width * TILE_DP, height: height * TILE_DP }, cameraStyle]}>
        <Terrain map={map} chunks={chunks} breeze={animateScenery ? breeze : null}
          playerChunkX={Math.floor(tile.x / CHUNK_TILES)} playerChunkY={Math.floor(tile.y / CHUNK_TILES)} />
        <Buildings buildings={visibleBuildings} />
        <VillageLights map={map} chunks={chunks} player={tile}>
          {sceneryOnly ? null : <BoundaryLayer map={map} grid={grid} chunks={chunks} />}
        </VillageLights>
        {!sceneryOnly && route && route.length > 1 ? <WalkingTrail route={route} /> : null}

        <Crops map={map} garden={state.life.garden} nowMs={nowMs} chunks={chunks} markerFontSize={sceneryOnly ? null : markerFontSize} />
        <ForageLayer map={map} foraged={state.life.foraged} chunks={chunks} day={todayKey(new Date(nowMs))}
          player={tile} breeze={animateScenery ? breeze : null} showSpark={!sceneryOnly} />
        {sceneryOnly ? null : (
          <>
            <BuildingEntrances map={map} buildings={visibleBuildings} markerFontSize={markerFontSize} />
            <PhotoMarkers map={map} chunks={chunks} markerFontSize={markerFontSize} />
            <FishingMarker map={map} player={tile} chunks={chunks} markerFontSize={markerFontSize} />
          </>
        )}

        <VillagePeople key={map.id} map={map} chunks={chunks} active={active} quiet={sceneryOnly} />

        <Animated.View
          testID="rpg-player-avatar"
          accessibilityLabel={sceneryOnly ? '앉아 쉬는 어르신' : `주인공 어르신 (${tile.x}, ${tile.y})`}
          style={[styles.player, playerStyle]}>
          <PlayerImage cp={arcadeState.cp} facing={facing} walking={walking} active={active} reduceMotion={reduceMotion} pose={pose} />
          {active && !sceneryOnly && celebration != null && celebrationProp && !pose ? (
            <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.activityProp}>
              <Image source={LIFE_PROP_SPRITES[celebrationProp]} style={styles.activityPropImage} contentFit="contain" />
            </View>
          ) : null}
          {active && !sceneryOnly && celebration != null ? (
            <PixelFx key={celebration} name="holein" scale={0.75} onDone={() => onCelebrationDone?.(celebration)} style={styles.celebration} />
          ) : null}
        </Animated.View>
        <Animated.View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no"
          style={[styles.boundaryHint, boundaryStyle]} />
      </Animated.View>
      <View pointerEvents="none" style={styles.vignette} />
    </View>
  );
}

function VillageLights({ children, ...props }: React.PropsWithChildren<Omit<React.ComponentProps<typeof LanternLights>, 'opacity'>>) {
  const light = villageLighting(useVillageClock().hour);
  return (
    <>
      {light.terrainOpacity > 0 ? <View pointerEvents="none" testID="world-terrain-light"
        style={[StyleSheet.absoluteFill, { backgroundColor: light.tint }]} /> : null}
      {children}
      {light.lanternOpacity > 0 ? <LanternLights {...props} opacity={light.lanternOpacity} /> : null}
    </>
  );
}

const Terrain = React.memo(function Terrain({ map, chunks, playerChunkX, playerChunkY, breeze }: {
  map: MapDef;
  chunks: readonly { cx: number; cy: number }[];
  playerChunkX: number;
  playerChunkY: number;
  breeze: SharedValue<number> | null;
}) {
  return chunks.map(({ cx, cy }) => (
    <MapChunk key={`${map.id}:${cx},${cy}`} map={map} cx={cx} cy={cy}
      breeze={cx === playerChunkX && cy === playerChunkY ? breeze : null} />
  ));
});

const BoundaryLayer = React.memo(function BoundaryLayer({ map, grid, chunks }: {
  map: MapDef; grid: PassGrid; chunks: readonly { cx: number; cy: number }[];
}) {
  return chunks.map(({ cx, cy }) => <MapBoundaryChunk key={`${map.id}:${cx},${cy}`} map={map} grid={grid} cx={cx} cy={cy} />);
});

const WalkingTrail = React.memo(function WalkingTrail({ route }: { route: readonly TilePoint[] }) {
  return route.slice(1, ROUTE_PREVIEW_TILES + 1).map(({ x, y }, index) => (
    <View key={`${x},${y}`} pointerEvents="none" accessible={false}
      importantForAccessibility="no" accessibilityElementsHidden
      style={[
        styles.routeDot,
        { left: (x + 0.5) * TILE_DP - 8, top: (y + 0.5) * TILE_DP - 8 },
        index === 0 && styles.routeNext,
        index === route.length - 2 && styles.routeEnd,
      ]} />
  ));
});

/** 걷는 그림의 프레임만 갱신해 배경과 주변 인물을 다시 그리지 않습니다. */
const PlayerImage = React.memo(function PlayerImage({ cp, facing, walking, active, reduceMotion, pose }: {
  cp: number; facing: Facing; walking: boolean; active: boolean; reduceMotion: boolean | null; pose: PlayerPose | null;
}) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active || reduceMotion !== false || !walking || pose) return;
    const interval = setInterval(() => setFrame((current) => (current + 1) % 4), WALK_FRAME_MS);
    return () => clearInterval(interval);
  }, [active, walking, reduceMotion, pose]);
  const direction = facing === 'left' || facing === 'right' ? 'side' : facing;
  const walkSprite = playerSpriteForTier(
    playerTierForCp(cp), direction, active && reduceMotion === false && walking, reduceMotion === false ? frame : 0,
  );
  return <Image source={pose ? PLAYER_POSE_SPRITES[pose] : walkSprite} style={[styles.playerImage, !pose && facing === 'left' && styles.flipped]} contentFit="contain" />;
});

/** 텃밭 작물 — 텃밭이나 시간이 바뀔 때만 다시 그립니다. */
const Crops = React.memo(function Crops({ map, garden, nowMs, chunks, markerFontSize }: { map: MapDef; garden: GardenPlot[]; nowMs: number; chunks: readonly { cx: number; cy: number }[]; markerFontSize: number | null }) {
  if (map.id !== 'field') return null;
  return (
    <>
      {FARM_PLOTS.map((spot, index) => {
        const plot = garden[index];
        const stage = plot ? cropStage(plot, nowMs) : null;
        if (!plot?.cropId || stage === null || !isNearVisibleChunks(spot.x, spot.y, chunks)) return null;
        return (
          <React.Fragment key={`crop-${index}`}>
            <Image source={CROP_SPRITES[plot.cropId][stage]}
              style={[styles.tile, { left: spot.x * TILE_DP, top: spot.y * TILE_DP }]} contentFit="contain" accessibilityIgnoresInvertColors />
            {stage === 2 && markerFontSize !== null ? <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
              style={[styles.harvestMarker, { left: spot.x * TILE_DP + 2, top: spot.y * TILE_DP - 20 }]}>
              <Text style={[styles.harvestMarkerText, { fontSize: markerFontSize }]}>수확</Text>
            </View> : null}
          </React.Fragment>
        );
      })}
    </>
  );
});

/**
 * 낚시 표식: 가까운 선착장 하나와, 지도마다 정해진 물가 몇 곳. 물가 칸 전부에 띄우지는 않습니다
 * (표식이 없는 물가에서도 서면 행동 버튼으로 낚시할 수 있습니다).
 */
const FishingMarker = React.memo(function FishingMarker({ map, player, chunks, markerFontSize }: { map: MapDef; player: { x: number; y: number }; chunks: readonly { cx: number; cy: number }[]; markerFontSize: number }) {
  const { docks, shore } = fishingMarkers(map);
  let nearest: TilePoint | undefined;
  let bestDistance = Infinity;
  for (const dock of docks) {
    const distance = Math.abs(dock.x - player.x) + Math.abs(dock.y - player.y);
    if (distance <= 2 && distance < bestDistance) {
      nearest = dock;
      bestDistance = distance;
    }
  }
  return <>
    {nearest ? <FishingLabel id="dock" x={nearest.x} y={nearest.y} lift={48} fontSize={markerFontSize} /> : null}
    <ShoreFishingLabels shore={shore} chunks={chunks} fontSize={markerFontSize} />
  </>;
});

const ShoreFishingLabels = React.memo(function ShoreFishingLabels({ shore, chunks, fontSize }: {
  shore: readonly TilePoint[]; chunks: readonly { cx: number; cy: number }[]; fontSize: number;
}) {
  return shore.filter(({ x, y }) => isNearVisibleChunks(x, y, chunks)).map(({ x, y }) => (
    <FishingLabel key={`${x}-${y}`} id={`shore-${x}-${y}`} x={x} y={y} lift={20} fontSize={fontSize} />
  ));
});

const FishingLabel = React.memo(function FishingLabel({ id, x, y, lift, fontSize }: {
  id: string; x: number; y: number; lift: number; fontSize: number;
}) {
  return <View testID={`fishing-marker-${id}`} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.fishingMarker, { left: x * TILE_DP + 2, top: y * TILE_DP - lift }]}>
    <Text style={[styles.fishingMarkerText, { fontSize }]}>낚시</Text>
  </View>;
});

/**
 * 가까운 채집 자리 하나에만 움직임을 더합니다.
 */
const ForageLayer = React.memo(function ForageLayer({ map, foraged, chunks, day, player, breeze, showSpark }: {
  map: MapDef;
  foraged: LifeState['foraged'];
  chunks: readonly { cx: number; cy: number }[];
  day: string;
  player: TilePoint;
  breeze: SharedValue<number> | null;
  showSpark: boolean;
}) {
  const visible = useMemo(() => forageSpawns(map, day).filter((spawn) =>
    isNearVisibleChunks(spawn.x, spawn.y, chunks) && !(foraged.day === day && foraged.keys.includes(`${map.id}:${spawn.key}`))),
  [map, foraged, chunks, day]);

  let nearest: ForageSpawn | undefined;
  if (breeze) {
    let best = FORAGE_SWAY_RANGE + 1;
    for (const spawn of visible) {
      const distance = Math.abs(spawn.x - player.x) + Math.abs(spawn.y - player.y);
      if (distance < best) {
        nearest = spawn;
        best = distance;
      }
    }
  }
  const beach = map.id === 'seaside';
  return visible.map((spawn) => (
    <ForageMarker key={spawn.key} spawn={spawn} beach={beach} breeze={spawn === nearest ? breeze : null} showSpark={showSpark} />
  ));
});

const ForageMarker = React.memo(function ForageMarker({ spawn, beach, breeze, showSpark }: {
  spawn: ForageSpawn;
  beach: boolean;
  breeze: SharedValue<number> | null;
  showSpark: boolean;
}) {
  const swayStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${beach ? 0 : Math.sin((breeze?.get() ?? 0) * Math.PI * 2) * FORAGE_SWAY_DEG}deg` }],
  }));
  const sparkStyle = useAnimatedStyle(() => ({ opacity: 1 - (breeze?.get() ?? 0) * 0.5 }));
  return (
    <Animated.View pointerEvents="none" style={[styles.forage, { left: spawn.x * TILE_DP + 2, top: spawn.y * TILE_DP + 2 }, swayStyle]}>
      <Image source={beach ? PLAY_SPRITES.sandMound : PLAY_SPRITES.bush}
        style={styles.forageBush} contentFit="contain" accessibilityIgnoresInvertColors />
      {showSpark ? <Animated.View style={[styles.forageSpark, sparkStyle]}>
        <Image source={PLAY_SPRITES.spark} style={styles.forageBush} contentFit="contain" accessibilityIgnoresInvertColors />
      </Animated.View> : null}
    </Animated.View>
  );
});

/** 가까운 사진 명소는 작은 표식으로 안내하고, 멀리 있는 표식은 그리지 않습니다. */
const PhotoMarkers = React.memo(function PhotoMarkers({ map, chunks, markerFontSize }: { map: MapDef; chunks: readonly { cx: number; cy: number }[]; markerFontSize: number }) {
  return <>{PHOTO_SPOTS.filter((spot) => spot.mapId === map.id && isNearVisibleChunks(spot.x, spot.y, chunks)).map((spot) => (
    <View key={spot.id} testID={`photo-marker-${spot.id}`} pointerEvents="none" accessible={false}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.photoMarker, { left: spot.x * TILE_DP + 2, top: spot.y * TILE_DP - 20 }]}>
      <Text style={[styles.photoMarkerText, { fontSize: markerFontSize }]}>사진</Text>
    </View>
  ))}</>;
});

/** 지붕을 포함한 그림이 화면 근처에 있는 건물만 표시합니다. */
const Buildings = React.memo(function Buildings({ buildings }: { buildings: readonly MapBuilding[] }) {
  return buildings.map((building) => (
    <Image
      key={`building-${building.id}-${building.x}-${building.y}`}
      source={BUILDING_SPRITES[building.id]}
      style={{
        position: 'absolute',
        left: building.x * TILE_DP,
        top: (building.y - 1) * TILE_DP,
        width: building.width * TILE_DP,
        height: (building.height + 1) * TILE_DP,
      }}
      contentFit="contain"
      contentPosition="bottom"
      accessibilityIgnoresInvertColors
      accessibilityLabel={building.name}
    />
  ));
});

const BuildingEntrances = React.memo(function BuildingEntrances({ map, buildings, markerFontSize }: {
  map: MapDef; buildings: readonly MapBuilding[]; markerFontSize: number;
}) {
  return buildings.map((building) => {
    const label = building.busStop ? '버스' : building.facilityRoute ? '입구' : building.id === 'pavilion' ? '쉼터' : null;
    if (!label || !isWalkable(map, building.door.x, building.door.y)) return null;
    const doorLeft = building.door.x * TILE_DP;
    const doorTop = building.door.y * TILE_DP;
    return (
      <View key={`entrance-${building.id}-${building.x}-${building.y}`} testID={`entrance-marker-${building.id}`}
        pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.entrance, { left: doorLeft - TILE_DP / 2, top: doorTop }]}>
        <View style={styles.entranceMat}>
          <View style={styles.entranceChevron} />
        </View>
        <View style={styles.entranceLabelSlot}>
          <View style={styles.entranceMarker}>
            <Text style={[styles.entranceMarkerText, { fontSize: markerFontSize }]}>{label}</Text>
          </View>
        </View>
      </View>
    );
  });
});

const styles = StyleSheet.create({
  viewport: { flex: 1, width: '100%', height: '100%', overflow: 'hidden', backgroundColor: '#356347' },
  mapLayer: { position: 'absolute', left: 0, top: 0 },
  routeDot: {
    position: 'absolute', width: 16, height: 16, borderRadius: 8, borderWidth: 3,
    borderColor: '#28482E', backgroundColor: '#FFF8E7', transform: [{ scale: 0.65 }],
  },
  routeNext: { transform: [{ scale: 1 }] },
  routeEnd: { borderRadius: 2, transform: [{ rotate: '45deg' }] },
  tile: { position: 'absolute', width: TILE_DP, height: TILE_DP },
  forage: { position: 'absolute', width: TILE_DP - 4, height: TILE_DP - 4 },
  forageBush: { width: '100%', height: '100%' },
  forageSpark: { position: 'absolute', right: -4, top: -6, width: 22, height: 22 },
  photoMarker: { position: 'absolute', minWidth: 44, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: '#76542D', backgroundColor: '#FFF4D7', alignItems: 'center' },
  photoMarkerText: { color: '#573A1F', fontWeight: '700' },
  fishingMarker: { position: 'absolute', minWidth: 44, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: '#1E6F94', backgroundColor: '#E7F5F6', alignItems: 'center' },
  fishingMarkerText: { color: '#174A63', fontWeight: '700' },
  harvestMarker: { position: 'absolute', minWidth: 44, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: '#79530F', backgroundColor: '#FFF1C7', alignItems: 'center' },
  harvestMarkerText: { color: '#573A1F', fontWeight: '700' },
  entrance: { position: 'absolute', width: TILE_DP * 2, height: TILE_DP, alignItems: 'center', justifyContent: 'center' },
  entranceMat: { width: 30, height: 22, borderRadius: 3, borderWidth: 2, borderColor: '#234A3E', backgroundColor: '#F6E7AE', alignItems: 'center', justifyContent: 'center' },
  entranceChevron: { width: 9, height: 9, marginTop: 4, borderTopWidth: 3, borderLeftWidth: 3, borderColor: '#234A3E', transform: [{ rotate: '45deg' }] },
  entranceLabelSlot: { position: 'absolute', left: 0, right: 0, bottom: TILE_DP + 2, alignItems: 'center' },
  entranceMarker: { minWidth: 44, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: '#0E5142', backgroundColor: '#E4EDDA', alignItems: 'center' },
  entranceMarkerText: { color: '#0E5142', fontWeight: '700' },
  player: { position: 'absolute', left: 0, top: 0, width: PLAYER_SPRITE_DP, height: PLAYER_SPRITE_DP },
  playerImage: { width: PLAYER_SPRITE_DP, height: PLAYER_SPRITE_DP },
  celebration: { position: 'absolute', left: 2, bottom: 8 },
  activityProp: { position: 'absolute', right: 0, bottom: 10, width: 32, height: 32 },
  activityPropImage: { width: 32, height: 32 },
  flipped: { transform: [{ scaleX: -1 }] },
  boundaryHint: {
    position: 'absolute', left: 0, top: 0, width: CONTACT_WIDTH, height: CONTACT_HEIGHT,
    borderWidth: 2, borderRadius: 2, borderColor: '#654324', backgroundColor: '#FFF0BD',
  },
  vignette: {
    position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
    borderWidth: 14, borderColor: 'rgba(24, 38, 32, 0.32)',
  },
});
