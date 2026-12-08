import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { todayKey } from '@/rpg/daily-reset';
import { CROP_SPRITES } from '@/rpg/rpg-sprites';

import { CROP_IDS, CROPS, type CropId, cropRemainingMs, cropStage, formatCropTime, type GardenPlot, WATER_BONUS_RATIO } from '../life';

const GROWTH_NAMES = ['새싹', '자라는 중', '수확할 때'] as const;

export function GardenPanel({ plotIndex, plot, nowMs, notice, onPlant, onWater, onHarvest }: {
  plotIndex: number;
  plot: GardenPlot;
  nowMs: number;
  notice: string | null;
  onPlant: (id: CropId) => void;
  onWater: () => void;
  onHarvest: () => void;
}) {
  const cropId = plot.cropId;
  const stage = cropStage(plot, nowMs);
  const status = notice ? (
    <AppText testID="garden-notice" variant="bodyStrong" style={styles.notice} accessibilityLiveRegion="polite">{notice}</AppText>
  ) : null;

  if (cropId === null || stage === null) {
    return (
      <>
        <AppText variant="sectionTitle" style={styles.title}>{plotIndex + 1}번 밭에 심을 씨앗</AppText>
        {status}
        <AppText variant="body" style={styles.body}>씨앗은 무료예요. 물을 한 번 주면 아래 시간만큼 빨라져요.</AppText>
        {CROP_IDS.map((id) => {
          const seed = CROPS[id];
          const harvest = `수확까지 ${formatCropTime(seed.growMs)} · 도토리 +${seed.acorns}`;
          const water = `물 주면 ${formatCropTime(seed.growMs * WATER_BONUS_RATIO)} 단축`;
          return (
            <View key={id} style={styles.seed}>
              <SeniorButton testID={`plant-${id}`} label={`${seed.name} 심기`}
                accessibilityLabel={`${seed.name} 심기. ${harvest}. ${water}.`}
                leftAccessory={<Image source={CROP_SPRITES[id][2]} style={styles.seedImage} contentFit="contain" accessible={false} />}
                variant="primary" onPress={() => onPlant(id)} />
              <AppText variant="caption" style={styles.body} accessible={false} importantForAccessibility="no">{harvest}</AppText>
              <AppText variant="caption" style={styles.body} accessible={false} importantForAccessibility="no">{water}</AppText>
            </View>
          );
        })}
      </>
    );
  }

  const crop = CROPS[cropId];
  const remaining = cropRemainingMs(plot, nowMs);
  const progress = Math.floor((1 - remaining / crop.growMs) * 100);
  const watered = plot.wateredDay === todayKey(new Date(nowMs));
  const estimate = stage === 2 ? '다 자랐어요.' : `수확까지 약 ${formatCropTime(remaining)}`;
  return (
    <>
      <AppText variant="sectionTitle" style={styles.title}>{plotIndex + 1}번 밭 · {crop.name}</AppText>
      <View style={styles.cropCard}>
        <Image source={CROP_SPRITES[cropId][stage]} style={styles.cropImage} contentFit="contain" accessible={false} />
        <View style={styles.cropDetails}>
          <AppText variant="bodyStrong" style={styles.body}>{GROWTH_NAMES[stage]}</AppText>
          <AppText variant="body" style={styles.body}>{estimate}</AppText>
          <View style={styles.track} pointerEvents="none" accessible={false} importantForAccessibility="no">
            <View style={[styles.fill, { width: `${progress}%` }]} />
          </View>
          <AppText variant="caption" style={styles.body}>수확하면 도토리 +{crop.acorns}</AppText>
        </View>
      </View>
      {status}
      {stage === 2
        ? <SeniorButton testID="garden-harvest" label={`${crop.name} 수확하기`} variant="primary" onPress={onHarvest} />
        : watered
          ? <AppText variant="body" style={styles.body}>오늘 물을 줬어요.</AppText>
          : <SeniorButton testID="garden-water" label={`${crop.name}에 물 주기`} variant="primary" onPress={onWater} />}
    </>
  );
}

const styles = StyleSheet.create({
  title: { color: PixelPalette.ink },
  body: { color: PixelPalette.inkSoft },
  notice: { color: PixelPalette.pineDark },
  seed: { gap: Spacing.xs, padding: Spacing.sm, backgroundColor: PixelPalette.hanji, borderColor: PixelPalette.woodLight, borderWidth: 1, borderRadius: PixelRadius },
  seedImage: { width: 36, height: 36 },
  cropCard: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.sm,
    backgroundColor: PixelPalette.hanji, borderColor: PixelPalette.woodLight, borderWidth: 2, borderRadius: PixelRadius,
  },
  cropImage: { width: 56, height: 56 },
  cropDetails: { flex: 1, gap: Spacing.xs },
  track: { height: 10, overflow: 'hidden', backgroundColor: PixelPalette.hanjiShade, borderColor: PixelPalette.wood, borderWidth: 1 },
  fill: { height: '100%', backgroundColor: PixelPalette.pine },
});
