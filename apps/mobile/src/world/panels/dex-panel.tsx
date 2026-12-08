import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, Card, SectionHeader, SeniorButton } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';
import { useAppState } from '@/hooks/use-app-state';
import { itemSprite, POSTCARDS } from '@/rpg/rpg-sprites';
import { useRpg } from '@/rpg/rpg-store';

import { DEX, knownPhotoCount, PHOTO_SPOTS } from '../explore';
import { discoveryGuide } from '../hud/discovery-goal';
import { photoWalkingGoal, type WalkingGoal } from '../hud/walking-destinations';
import { hasDiscovered } from '../life';
import { getMap } from '../maps';

/** 도감: 찾은 것은 그림과 가진 개수, 못 찾은 것은 어디서 찾는지 안내 */
export function DexPanel({ nowMs, onGuide }: { nowMs: number; onGuide: (goal: WalkingGoal) => void }) {
  const { state } = useRpg();
  const { width, fontScale } = useWindowDimensions();
  const { largeTextEnabled } = useAppState();
  const wideCells = width < 480 || fontScale >= 1.3 || largeTextEnabled;
  const singleColumn = fontScale >= 1.8 || (width < 360 && (fontScale >= 1.3 || largeTextEnabled));
  const life = state.life;
  const found = DEX.filter((entry) => hasDiscovered(life, entry.id)).length;
  const next = found < DEX.length ? discoveryGuide({ life, mapId: state.mapId, player: state.playerPos, nowMs }) : null;
  return (
    <View style={{ gap: Spacing.md }}>
      <SectionHeader title={`청솔 도감 ${found} / ${DEX.length}`} description="낚고, 거두고, 주운 것이 차례로 채워집니다" />
      {next ? (
        <Card style={styles.discoveryCard}>
          <AppText variant="body" style={styles.discoveryHint}>{next.hint}</AppText>
          <SeniorButton testID="dex-next-discovery" label={`${next.goal.destination.name} 길 안내`} variant="primary"
            onPress={() => onGuide(next.goal)} />
        </Card>
      ) : (
        <AppText variant="body" style={styles.discoveryHint}>
          {found === DEX.length ? '마을의 선물을 모두 발견했어요.' : '아직 찾지 못한 물건의 위치 힌트를 아래에서 살펴보세요.'}
        </AppText>
      )}
      <View style={styles.grid}>
        {DEX.map((entry) => {
          const known = hasDiscovered(life, entry.id);
          const sprite = known ? itemSprite(entry.id) : null;
          const count = life.items[entry.id] ?? 0;
          return (
            <View key={entry.id} style={[styles.cell, wideCells && styles.wideCell, singleColumn && styles.singleCell, !known && styles.cellUnknown]}
              accessible accessibilityLabel={known ? `${entry.name}, ${count}개 가지고 있음` : `아직 못 찾음, ${entry.hint}`}>
              {known && sprite ? <Image source={sprite} style={styles.icon} contentFit="contain" /> : <AppText style={styles.question}>?</AppText>}
              <AppText variant="caption" style={styles.name}>{known ? entry.name : '???'}</AppText>
              <AppText variant="caption" style={styles.meta}>{known ? `가방 ${count}개` : entry.hint}</AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** 사진 앨범: 명소별 엽서와 찍은 날 */
export function AlbumPanel({ onGuide }: { onGuide: (goal: WalkingGoal) => void }) {
  const { state } = useRpg();
  const photos = state.life.photos;
  const spots = PHOTO_SPOTS.map((spot) => ({ spot, photo: photos.find(({ spotId }) => spotId === spot.id) }));
  const ordered = spots.sort((a, b) => {
    if (a.photo && b.photo) return b.photo.day.localeCompare(a.photo.day);
    if (a.photo || b.photo) return a.photo ? -1 : 1;
    return Number(b.spot.mapId === state.mapId) - Number(a.spot.mapId === state.mapId);
  });
  return (
    <View style={{ gap: Spacing.md }}>
      <SectionHeader title={`사진 앨범 ${knownPhotoCount(photos)} / ${PHOTO_SPOTS.length}`} description="명소에서 ‘사진 찍기’를 누르면 앨범에 붙습니다" />
      {ordered.map(({ spot, photo }) => {
        const goal = photoWalkingGoal(spot);
        return (
          <Card key={spot.id} style={styles.photoCard}>
            {photo && POSTCARDS[spot.id] ? (
              <Image source={POSTCARDS[spot.id]} style={styles.postcard} contentFit="cover" accessibilityLabel={`${spot.name} 사진`} />
            ) : null}
            <AppText variant="bodyStrong" style={styles.name}>{spot.name}</AppText>
            <AppText variant="caption" style={styles.meta}>{getMap(spot.mapId).name} · {photo ? `${photo.day}에 찍음` : '아직 찍지 않았어요'}</AppText>
            {photo ? <AppText variant="body" style={styles.discoveryHint}>{spot.caption}</AppText> : null}
            {goal ? <SeniorButton testID={`album-guide-${spot.id}`} label={photo ? '다시 가기' : '사진 명소로 가기'}
              accessibilityLabel={`${spot.name} ${photo ? '다시 가기' : '길 안내'}`}
              variant="secondary" onPress={() => onGuide(goal)} /> : null}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  cell: { width: '31%', minHeight: 116, padding: Spacing.sm, borderRadius: PixelRadius, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D8C7A6', alignItems: 'center', gap: 2 },
  wideCell: { width: '48%' },
  singleCell: { width: '100%' },
  cellUnknown: { backgroundColor: '#EFE8D8' },
  icon: { width: 52, height: 52 },
  question: { fontSize: 34, lineHeight: 52, color: '#A08D6E', fontFamily: FontWeights.strong },
  name: { color: '#182620', textAlign: 'center' },
  discoveryCard: { gap: Spacing.sm },
  discoveryHint: { color: PixelPalette.pineDark },
  meta: { color: '#526451', textAlign: 'center' },
  photoCard: { gap: 6 },
  postcard: { width: '100%', aspectRatio: 4 / 3, borderRadius: PixelRadius },
});
