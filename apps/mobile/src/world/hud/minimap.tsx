import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';

import { MAP_REGIONS, regionName } from '../maps';
import { PHOTO_SPOTS } from '../explore';
import type { MapDef } from '../maps/map-types';
import { mapHeight, mapWidth } from '../maps/tiles';
import { useEffectiveSafeAreaInsets } from '@/hooks/use-effective-safe-area-insets';
import { walkingDestinations, type MapDestination, type WalkingDestination } from './walking-destinations';
import { walkingDistancesFrom, type TilePoint } from './walking-route';
import { routeCorners, rowRuns } from './minimap-runs';

const MAP_TABS = [
  { id: 'map', title: '지도' },
  { id: 'destinations', title: '목적지' },
] as const;
const CATEGORIES: { id: MapDestination['category']; title: string }[] = [
  { id: 'place', title: '마을 시설' },
  { id: 'activity', title: '생활 활동' },
  { id: 'photo', title: '사진 명소' },
];

export function Minimap({ map, player, visible, onClose, companionId = null, reduceMotion = null, route, guidance, onStartGuidance, onStopGuidance }: {
  map: MapDef;
  player: { x: number; y: number };
  visible: boolean;
  onClose: () => void;
  companionId?: string | null;
  reduceMotion?: boolean | null;
  route: readonly TilePoint[] | null;
  guidance: { name: string; text: string } | null;
  onStartGuidance: (destination: WalkingDestination) => void;
  onStopGuidance: () => void;
}) {
  const { width: screenW, scale = 1 } = useWindowDimensions();
  const insets = useEffectiveSafeAreaInsets();
  const [tab, setTab] = useState<(typeof MAP_TABS)[number]['id']>('map');
  const showMap = visible && tab === 'map';
  const area = regionName(map.id, player.x, player.y);
  const corners = useMemo(() => showMap && route ? routeCorners(route) : [], [showMap, route]);
  const finish = route?.at(-1);
  const regions = MAP_REGIONS[map.id];
  const w = mapWidth(map);
  const h = mapHeight(map);
  // 칸 크기를 실제 픽셀에 맞춰야 행 사이에 틈이 생기지 않습니다.
  const maxMapWidth = Math.min(screenW - insets.left - insets.right - 2 * Spacing.lg, 696) - 2 * Spacing.lg;
  const cell = Math.max(1, Math.floor(Math.min(8, maxMapWidth / w) * scale)) / scale;
  const rows = useMemo(() => map.layout.map(rowRuns), [map]);
  const photoSpots = useMemo(() => PHOTO_SPOTS.filter((spot) => spot.mapId === map.id), [map.id]);
  return (
    <Modal visible={visible} transparent animationType={reduceMotion === false ? 'fade' : 'none'} onRequestClose={onClose}>
      <View style={[styles.backdrop, {
        paddingTop: insets.top + Spacing.lg, paddingBottom: insets.bottom + Spacing.lg,
        paddingLeft: insets.left + Spacing.lg, paddingRight: insets.right + Spacing.lg,
      }]}>
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.header}>
            <View style={styles.heading}>
              <AppText variant="sectionTitle" accessibilityRole="header" style={styles.title}>{map.name} 지도</AppText>
              <AppText variant="caption" style={styles.legend}>현재 위치 · {area}</AppText>
            </View>
            <Pressable testID="btn-close-minimap" accessibilityRole="button" accessibilityLabel="지도 닫기" onPress={onClose} style={styles.close}>
              <AppText variant="bodyStrong" style={styles.title}>닫기</AppText>
            </Pressable>
          </View>
          <View accessibilityRole="tablist" style={styles.tabRow}>
            {MAP_TABS.map(({ id, title }) => (
              <SeniorButton key={id} testID={`minimap-tab-${id}`} label={title} fullWidth={false} style={styles.tab}
                accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)}
                variant={tab === id ? 'primary' : 'secondary'} />
            ))}
          </View>
          <ScrollView key={tab} style={styles.cardScroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator>
            {guidance ? (
              <View style={styles.guide}>
                <AppText variant="bodyStrong" style={styles.title}>{guidance.name}</AppText>
                <AppText variant="body" style={styles.title}>{guidance.text}</AppText>
                <SeniorButton label="길 안내 끝내기" onPress={onStopGuidance} variant="secondary" />
              </View>
            ) : null}
            {showMap ? (
              <>
                <View testID="minimap-preview" style={{ width: cell * w, height: cell * h, alignSelf: 'center' }} accessible
                  accessibilityLabel={`${area}에 있어요. 빨간 점은 내 위치, 갈색 영역은 건물입니다.${companionId ? ' 함께 걷는 이웃은 곁에 있어요.' : ''} 장소는 목적지 탭에서 고를 수 있어요.`}>
                  {rows.map((runs, y) => (
                    <View key={y} style={{ flexDirection: 'row', height: cell }}>
                      {runs.map((run, i) => (
                        <View key={i} style={{ width: run.length * cell, height: cell, backgroundColor: run.color }} />
                      ))}
                    </View>
                  ))}
                  {map.buildings.map((building) => (
                    <React.Fragment key={`building-${building.id}-${building.x}-${building.y}`}>
                      <View pointerEvents="none" style={[styles.buildingFootprint, {
                        left: building.x * cell, top: building.y * cell,
                        width: building.width * cell, height: building.height * cell,
                      }]} />
                      {(building.facilityRoute || building.busStop) ? (
                        <View pointerEvents="none" style={[styles.doorMark, {
                          left: (building.door.x + 0.5) * cell - 4, top: (building.door.y + 0.5) * cell - 4,
                        }]} />
                      ) : null}
                    </React.Fragment>
                  ))}
                  {map.npcs.filter((npc) => npc.id !== companionId).map((npc) => (
                    <View key={npc.id} style={[styles.dot, styles.npcDot, { left: (npc.x + 0.5) * cell - 4, top: (npc.y + 0.5) * cell - 4 }]} />
                  ))}
                  {map.buildings.filter((b) => b.busStop).map((b) => (
                    <View key={`bus-${b.x}`} style={[styles.busMark, { left: (b.door.x + 0.5) * cell - 9, top: (b.door.y + 0.5) * cell - 9 }]}>
                      <AppText variant="caption" maxFontSizeMultiplier={1} style={styles.busText}>버스</AppText>
                    </View>
                  ))}
                  {photoSpots.map((spot) => (
                    <View key={`photo-${spot.id}`} pointerEvents="none" style={[styles.photoMark, { left: (spot.x + 0.5) * cell - 6, top: (spot.y + 0.5) * cell - 6 }]} />
                  ))}
                  {regions.map((region, index) => (
                    <View key={region.name} pointerEvents="none" style={[styles.label, { left: region.x * cell - 10, top: region.y * cell - 10 }]}>
                      <AppText variant="caption" maxFontSizeMultiplier={1} style={styles.labelText}>{index + 1}</AppText>
                    </View>
                  ))}
                  {corners.slice(1).map((point, index) => {
                    const previous = corners[index];
                    const left = (Math.min(point.x, previous.x) + 0.5) * cell;
                    const top = (Math.min(point.y, previous.y) + 0.5) * cell;
                    return (
                      <View key={index} pointerEvents="none" style={[styles.routeOutline, {
                        left: left - 2, top: top - 2, width: Math.abs(point.x - previous.x) * cell + 4,
                        height: Math.abs(point.y - previous.y) * cell + 4,
                      }]}>
                        <View style={styles.routeLine} />
                      </View>
                    );
                  })}
                  {finish ? <View style={[styles.routeDestination, {
                    left: (finish.x + 0.5) * cell - 10, top: (finish.y + 0.5) * cell - 10,
                  }]} /> : null}
                  <View style={[styles.dot, styles.playerDot, { left: (player.x + 0.5) * cell - 7, top: (player.y + 0.5) * cell - 7 }]} />
                </View>
                {regions.map((region, index) => (
                  <AppText key={region.name} variant="caption" style={styles.legend}>{index + 1} · {region.name}</AppText>
                ))}
                <View style={styles.legendRow}>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: '#E2574C' }]} /><AppText variant="caption" style={styles.legend}>나</AppText></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: '#FFFFFF' }]} /><AppText variant="caption" style={styles.legend}>이웃</AppText></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: '#1E6F94', borderRadius: 3 }]} /><AppText variant="caption" style={styles.legend}>버스 정류장</AppText></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, styles.buildingLegend]} /><AppText variant="caption" style={styles.legend}>건물</AppText></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, styles.doorLegend]} /><AppText variant="caption" style={styles.legend}>입구</AppText></View>
                  <View style={styles.legendItem}><View style={[styles.legendDot, styles.photoLegend]} /><AppText variant="caption" style={styles.legend}>사진 명소</AppText></View>
                  {finish ? <View style={styles.legendItem}><View style={[styles.legendDot, styles.targetLegend]} /><AppText variant="caption" style={styles.legend}>이번 목적지</AppText></View> : null}
                </View>
                {companionId ? <AppText variant="caption" style={styles.legend}>동행 중인 이웃은 내 곁에서 함께 걷고 있어요.</AppText> : null}
              </>
            ) : visible ? <DestinationList map={map} player={player} onStartGuidance={(destination) => {
              setTab('map');
              onStartGuidance(destination);
            }} /> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function DestinationList({ map, player, onStartGuidance }: {
  map: MapDef;
  player: TilePoint;
  onStartGuidance: (destination: WalkingDestination) => void;
}) {
  const options = useMemo(() => {
    const distance = walkingDistancesFrom(map, player);
    return walkingDestinations(map)
      .map((target) => ({ target, steps: Math.min(...target.tiles.map(distance)) }))
      .filter(({ steps }) => Number.isFinite(steps))
      .sort((a, b) => a.steps - b.steps);
  }, [map, player]);

  if (options.length === 0) {
    return <AppText variant="body" style={styles.title}>현재 위치에서 걸어갈 목적지가 없어요.</AppText>;
  }
  return CATEGORIES.map(({ id, title }) => {
    const group = options.filter(({ target }) => target.category === id);
    if (group.length === 0) return null;
    return (
      <View key={id} style={styles.destinations}>
        <AppText variant="bodyStrong" accessibilityRole="header" style={styles.title}>{title}</AppText>
        {group.map(({ target, steps }) => {
          const distance = steps === 0 ? '지금 있는 곳' : `${steps}칸`;
          return <SeniorButton key={target.id} testID={`minimap-guide-${target.id}`}
            label={`${target.name} · ${distance}`} accessibilityLabel={`${target.name} 길 안내. ${distance}.`} variant="secondary"
            onPress={() => onStartGuidance(target)} />;
        })}
      </View>
    );
  });
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: Spacing.lg },
  cardScroll: { flexShrink: 1, flexGrow: 0 },
  scrollContent: { gap: Spacing.md },
  card: { alignSelf: 'center', width: '100%', maxWidth: 696, flexShrink: 1, backgroundColor: '#FBF6EA', borderRadius: PixelRadius, padding: Spacing.lg, gap: Spacing.md },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  heading: { flex: 1 },
  tabRow: { flexDirection: 'row', gap: Spacing.sm },
  tab: { flex: 1, minWidth: 0 },
  guide: { padding: Spacing.sm, gap: Spacing.xs, borderColor: PixelPalette.woodLight, borderWidth: 1, backgroundColor: PixelPalette.hanji },
  title: { color: '#182620' },
  close: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', borderRadius: PixelRadius, backgroundColor: '#E8DFC9' },
  dot: { position: 'absolute', borderRadius: 999 },
  npcDot: { width: 8, height: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#182620' },
  buildingFootprint: { position: 'absolute', backgroundColor: '#70462B', borderColor: '#F1D5A7', borderWidth: 0.5 },
  doorMark: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFE5A0', borderWidth: 1, borderColor: '#573A1F' },
  buildingLegend: { borderRadius: 1, backgroundColor: '#70462B', borderColor: '#F1D5A7' },
  doorLegend: { backgroundColor: '#FFE5A0', borderColor: '#573A1F' },
  playerDot: { width: 14, height: 14, backgroundColor: '#E2574C', borderWidth: 2, borderColor: '#FFFFFF' },
  busMark: { position: 'absolute', width: 18, height: 18, borderRadius: 4, backgroundColor: '#1E6F94', alignItems: 'center', justifyContent: 'center' },
  busText: { color: '#FFFFFF', fontSize: 8, lineHeight: 10 },
  photoMark: { position: 'absolute', width: 12, height: 12, backgroundColor: '#F0BF4F', borderWidth: 2, borderColor: '#573A1F', transform: [{ rotate: '45deg' }] },
  photoLegend: { backgroundColor: '#F0BF4F', borderColor: '#573A1F', borderRadius: 0, transform: [{ rotate: '45deg' }] },
  label: { position: 'absolute', width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#24382B' },
  labelText: { color: '#FFFFFF', fontSize: 13, lineHeight: 17 },
  routeOutline: { position: 'absolute', padding: 1, borderRadius: 2, backgroundColor: '#FFF8E7' },
  routeLine: { flex: 1, backgroundColor: '#1F4027' },
  routeDestination: { position: 'absolute', width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: '#1F4027', backgroundColor: '#FFF8E7' },
  legend: { color: '#3D4F49' },
  destinations: { gap: 4 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: Spacing.sm },
  legendDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: '#182620' },
  targetLegend: { borderRadius: 3, borderColor: '#1F4027', backgroundColor: '#FFF8E7' },
});
