import { StyleSheet, View } from 'react-native';

import { AppText, Card, SectionHeader, SeniorButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { todayKey } from '@/rpg/daily-reset';
import { FARM_PLOTS } from '@/rpg/rpg-logic';
import { useRpg } from '@/rpg/rpg-store';
import { villageStyles } from '@/rpg/village-styles';

import { forageSpawns, knownPhotoCount, PHOTO_SPOTS } from '../explore';
import { forageAreaDestination, gardenDestination, photoWalkingGoal, walkingDestinations, type WalkingGoal } from '../hud/walking-destinations';
import { cropRemainingMs, cropStage, FISH, FISHING_WATER_NAMES, fishInWater, formatCropTime, houseComfort, HOUSE_SLOT_COUNT, isForaged } from '../life';
import { getMap, regionName } from '../maps';
import { fishingWaterForMap } from '../play/fishing';

export function OutingPanel({ nowMs, onGuide }: { nowMs: number; onGuide: (goal: WalkingGoal) => void }) {
  const { state } = useRpg();
  const { life } = state;
  const map = getMap(state.mapId);
  const today = todayKey(new Date(nowMs));
  const places = walkingDestinations(map);
  const fieldPlaces = walkingDestinations(getMap('field'));

  const plots = FARM_PLOTS.map((tile, index) => ({ tile, plot: life.garden[index] }));
  const ripe = plots.filter(({ plot }) => cropStage(plot, nowMs) === 2);
  const thirsty = plots.filter(({ plot }) => plot.cropId && cropStage(plot, nowMs) !== 2 && plot.wateredDay !== today);
  const empty = plots.filter(({ plot }) => !plot.cropId);
  const gardenTask = [
    { label: '수확할 밭으로 가기', plots: ripe },
    { label: '물 줄 밭으로 가기', plots: thirsty },
    { label: '씨앗 심을 밭으로 가기', plots: empty },
  ].find((task) => task.plots.length > 0);
  const gardenSummary = [
    ripe.length ? `수확 ${ripe.length}칸` : '',
    thirsty.length ? `물 주기 ${thirsty.length}칸` : '',
    empty.length ? `빈 밭 ${empty.length}칸` : '',
  ].filter(Boolean).join(' · ');
  const nextHarvest = Math.min(...plots.flatMap(({ plot }) => {
    const remaining = cropRemainingMs(plot, nowMs);
    return remaining > 0 ? [remaining] : [];
  }));

  const fishFound = FISH.filter((fish) => (life.fishLog[fish.id] ?? 0) > 0).length;
  const localFishing = places.find(({ id }) => id === 'fishing');
  const fishing = localFishing ?? fieldPlaces.find(({ id }) => id === 'fishing');
  const fishingMapId = localFishing ? map.id : 'field';
  const fishingWater = fishingWaterForMap(fishingMapId);
  const localFish = fishInWater(fishingWater);
  const localFishFound = localFish.filter((fish) => (life.fishLog[fish.id] ?? 0) > 0).length;
  const spawns = forageSpawns(map, today);
  const forageByRegion = new Map<string, number>();
  for (const spawn of spawns) {
    if (isForaged(life, today, `${map.id}:${spawn.key}`)) continue;
    const region = regionName(map.id, spawn.x, spawn.y);
    forageByRegion.set(region, (forageByRegion.get(region) ?? 0) + 1);
  }
  const photosLeft = PHOTO_SPOTS.filter((spot) => !life.photos.some((photo) => photo.spotId === spot.id));
  const nextPhoto = photosLeft.find((spot) => spot.mapId === map.id) ?? photosLeft[0];
  const photoGoal = nextPhoto ? photoWalkingGoal(nextPhoto) : null;
  const restTiles = places.filter(({ id }) => id === 'bench' || id === 'pavilion').flatMap(({ tiles }) => tiles);
  const rested = life.lastRestDay === today;
  const home = fieldPlaces.find(({ id }) => id === 'home');
  const furnished = houseComfort(life);

  return (
    <Card style={villageStyles.dailyCard}>
      <SectionHeader title="오늘의 느긋한 산책" description="마음이 가는 곳을 골라 걸어 보세요." />

      <View style={styles.activity}>
        <AppText variant="bodyStrong" style={styles.text}>텃밭 · {gardenSummary || '작물이 자라고 있어요'}</AppText>
        {ripe.length === 0 && Number.isFinite(nextHarvest) ? (
          <AppText variant="body" style={styles.text}>수확까지 약 {formatCropTime(nextHarvest)}</AppText>
        ) : null}
        {gardenTask ? <SeniorButton label={gardenTask.label} variant="secondary" onPress={() => onGuide({
          mapId: 'field', destination: gardenDestination(gardenTask.plots.map(({ tile }) => tile)),
        })} /> : null}
      </View>

      <View style={styles.activity}>
        <AppText variant="bodyStrong" style={styles.text}>낚시 · 발견한 물고기 {fishFound}/{FISH.length}종</AppText>
        {fishing ? <>
          <AppText variant="caption" style={styles.text}>{FISHING_WATER_NAMES[fishingWater]} · 발견 {localFishFound}/{localFish.length}종</AppText>
          <SeniorButton label={localFishing ? '낚시 자리로 가기' : '청솔마을 낚시 자리로 가기'} variant="secondary"
            onPress={() => onGuide({ mapId: fishingMapId, destination: fishing })} />
        </> : null}
      </View>

      <View style={styles.activity}>
        <AppText variant="bodyStrong" style={styles.text}>사진 · 다녀온 명소 {knownPhotoCount(life.photos)}/{PHOTO_SPOTS.length}곳</AppText>
        {photoGoal && nextPhoto ? <SeniorButton label={`${nextPhoto.name} 길 안내`} variant="secondary"
          onPress={() => onGuide(photoGoal)} /> : null}
      </View>

      <View style={styles.activity}>
        <AppText variant="bodyStrong" style={styles.text}>
          쉬어 가기 · {rested ? '오늘은 쉬는 시간을 가졌어요' : '벤치나 정자에서 잠깐 쉬어 보세요'}
        </AppText>
        {restTiles.length > 0 ? <SeniorButton label="쉼터로 가기" variant="secondary"
          onPress={() => onGuide({ mapId: map.id, destination: { id: 'rest', name: '쉼터', tiles: restTiles, actionIds: ['rest'] } })} /> : null}
      </View>

      <View style={styles.activity}>
        <AppText variant="bodyStrong" style={styles.text}>채집</AppText>
        {forageByRegion.size === 0 ? (
          <AppText variant="body" style={styles.text}>
            {spawns.length ? '이 마을의 오늘 선물은 모두 주웠어요.' : '풀숲이 있는 마을을 둘러보세요.'}
          </AppText>
        ) : Array.from(forageByRegion, ([region, count]) => {
          const destination = forageAreaDestination(map, region);
          const label = `${destination?.name ?? region} · 남은 선물 ${count}개`;
          return destination ? (
            <SeniorButton key={region} label={label} accessibilityHint="채집할 만한 지역까지 길을 안내합니다"
              variant="secondary" onPress={() => onGuide({ mapId: map.id, destination })} />
          ) : <AppText key={region} variant="body" style={styles.text}>{label}</AppText>;
        })}
      </View>

      {home ? (
        <View style={styles.activity}>
          <AppText variant="bodyStrong" style={styles.text}>내 집 · 가구를 놓은 자리 {furnished}/{HOUSE_SLOT_COUNT}칸</AppText>
          <SeniorButton label="집 꾸미러 가기" variant="secondary" onPress={() => onGuide({ mapId: 'field', destination: home })} />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  activity: { gap: Spacing.xs },
  text: { color: '#24382B' },
});
