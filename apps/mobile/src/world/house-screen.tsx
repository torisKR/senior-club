import { Image } from 'expo-image';
import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type ScrollView } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, Screen, SectionHeader, SeniorButton } from '@/components/ui';
import { ArcadeQuickSettings } from '@/arcade/arcade-quick-settings';
import { useArcade } from '@/arcade/arcade-store';
import { FocusedBackgroundAudio } from '@/audio/focused-background-audio';
import { playSfx } from '@/audio/sound-manager';
import { FontWeights, Spacing } from '@/constants/theme';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { useAppState } from '@/hooks/use-app-state';
import { FURNITURE_SPRITES, ONDOL_ROOM } from '@/rpg/rpg-sprites';
import { useRpg } from '@/rpg/rpg-store';
import { LETTER_ACTIVITIES } from '@/rpg/slow-letter';
import { LETTER_KEEPSAKES } from '@/rpg/slow-letter-panel';

import { withObjectParticle } from './josa';
import { buyFurniture, FURNITURE, FURNITURE_IDS, type FurnitureId, houseComfort, HOUSE_SLOT_COUNT, type LifeState, placeFurniture } from './life';

import { BGM_CLUB_LOUNGE } from '@/audio/bgm';

type HouseLayout = LifeState['houseSlots'];
type HouseDraft = { original: HouseLayout; slots: HouseLayout; previous: HouseLayout | null };
const sameLayout = (a: HouseLayout, b: HouseLayout) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * 내 집: 방 안 6칸에 가구를 골라 놓습니다(자유 드래그 대신 큰 칸 — 큰 글씨·큰 손가락에 맞춤).
 * 혈압약도 여기서 챙깁니다.
 */
export function HouseScreen() {
  const { state, applyLife, takeMedication } = useRpg();
  const { state: arcadeState, triggerHaptic } = useArcade();
  const { width, fontScale } = useWindowDimensions();
  const { largeTextEnabled } = useAppState();
  const stackShop = width < 360 || fontScale >= 1.3 || largeTextEnabled;
  const reduceMotion = useReduceMotion();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [draft, setDraft] = useState<HouseDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [placementEffect, setPlacementEffect] = useState<{ slot: number; key: number } | null>(null);
  const effectSequence = useRef(0);
  const life = state.life;
  const keepsake = state.slowLetter?.phase === 'complete' ? state.slowLetter.outcome.activity : null;
  const shownLife = draft ? { ...life, houseSlots: draft.slots } : life;
  const placedCount = houseComfort(shownLife);
  const scrollToRoom = () => scroll.current?.scrollTo({ y: 0, animated: reduceMotion === false });

  const buy = (id: FurnitureId) => {
    const ok = applyLife(({ life: current, acorns }) => {
      const bought = buyFurniture(current, id, acorns);
      return bought && { life: bought.life, acorns: -bought.cost };
    });
    if (ok) {
      playSfx('chime', arcadeState.soundEnabled);
      triggerHaptic('light');
      setNotice(`${withObjectParticle(FURNITURE[id].name)} 들였어요. 방에서 가구를 놓을 자리를 골라 보세요.`);
    }
    else setNotice(state.stats.acorns < FURNITURE[id].price ? '도토리가 조금 모자라요.' : '지금은 저장이 막혀 있어요. 잠시 뒤 다시 해 주세요.');
  };

  const preview = (id: FurnitureId | null) => {
    if (slot === null) return;
    const { houseSlots } = shownLife;
    if (houseSlots[slot] === id) return;
    const next = placeFurniture(shownLife, slot, id);
    if (!next) return;
    const original = draft?.original ?? life.houseSlots;
    const reverted = sameLayout(original, next.houseSlots);
    setDraft(reverted ? null : { original, slots: next.houseSlots, previous: houseSlots });
    const replaced = houseSlots[slot];
    const movedFrom = id ? houseSlots.indexOf(id) : -1;
    setNotice(reverted ? '저장된 방 배치로 돌아왔어요.' : [
      id ? `${slot + 1}번 칸에 ${withObjectParticle(FURNITURE[id].name)} 미리 놓았어요.` : `${slot + 1}번 칸을 비웠어요.`,
      movedFrom >= 0 ? `${movedFrom + 1}번 칸에서 옮겼어요.` : '',
      replaced ? `${FURNITURE[replaced].name}은 보관함으로 옮겼어요.` : '',
    ].filter(Boolean).join(' '));
    setSlot(null);
    scrollToRoom();
  };

  const undoPreview = () => {
    if (!draft?.previous) return;
    setDraft(sameLayout(draft.original, draft.previous) ? null : { ...draft, slots: draft.previous, previous: null });
    setSlot(null);
    setNotice('직전 배치로 돌아왔어요.');
  };

  const saveLayout = () => {
    if (!draft) return;
    let stale = false;
    const saved = applyLife(({ life: current }) => {
      stale = !sameLayout(current.houseSlots, draft.original) ||
        draft.slots.some((item) => item !== null && !current.ownedFurniture.includes(item));
      return stale ? null : { life: { ...current, houseSlots: draft.slots } };
    });
    if (!saved) {
      setNotice(stale ? '저장된 방이 달라졌어요. 미리보기를 취소하고 새로 꾸며 주세요.' : '가구 배치를 저장하지 못했어요. 미리보기를 보고 다시 저장할 수 있어요.');
      return;
    }
    playSfx('tileMatch', arcadeState.soundEnabled);
    triggerHaptic('light');
    const changedSlot = draft.slots.findIndex((item, index) => item !== null && item !== draft.original[index]);
    if (changedSlot >= 0) setPlacementEffect({ slot: changedSlot, key: ++effectSequence.current });
    setNotice('새로운 방 배치를 저장했어요.');
    setDraft(null);
    setSlot(null);
  };

  return (
    <Screen testID="house-screen" scrollRef={scroll}>
      <FocusedBackgroundAudio source={BGM_CLUB_LOUNGE} enabled={arcadeState.soundEnabled} />
      <View style={styles.roomSection}>
        <AppText variant="body">{draft ? '미리보기 중이에요. 다른 칸도 눌러서 꾸며 보세요.' : '가구를 놓을 자리를 눌러 보세요.'}</AppText>
        <View style={styles.room}>
          <Image source={ONDOL_ROOM} style={styles.roomBackdrop} contentFit="fill"
            pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" />
          {keepsake ? (
            <View testID="house-letter-keepsake" style={styles.letterShelf} pointerEvents="none"
              accessible accessibilityLabel={`느린 편지 기념품, ${LETTER_ACTIVITIES[keepsake].keepsake}`}>
              <Image source={LETTER_KEEPSAKES[keepsake]} style={styles.letterKeepsake} contentFit="contain" accessible={false} />
            </View>
          ) : null}
          <View style={styles.grid}>
            {shownLife.houseSlots.map((item, index) => (
              <Pressable
                key={index}
                testID={`house-slot-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`${index + 1}번 칸, ${item ? FURNITURE[item].name : '비어 있음'}${item !== life.houseSlots[index] ? ', 미리보기' : ''}`}
                accessibilityState={{ selected: slot === index }}
                onPress={() => { setNotice(null); setSlot(index); }}
                style={[styles.slot, item === null && styles.emptySlot,
                  item !== life.houseSlots[index] && styles.slotPreview, slot === index && styles.slotActive]}>
                <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.slotNumber}>
                  <AppText variant="caption" style={styles.slotNumberText}>{index + 1}</AppText>
                </View>
                {item ? (
                  <Image source={FURNITURE_SPRITES[item]} style={styles.furniture} contentFit="contain" accessible={false} />
                ) : (
                  <AppText variant="caption" style={styles.slotEmpty}>빈 칸</AppText>
                )}
                {placementEffect?.slot === index ? (
                  <PixelFx key={placementEffect.key} name="holein" scale={0.4} style={styles.placementEffect}
                    onDone={() => setPlacementEffect((current) => current?.key === placementEffect.key ? null : current)} />
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
        <AppText variant="body">배치 {placedCount}/{HOUSE_SLOT_COUNT}칸 · 보관 {life.ownedFurniture.length - placedCount}개</AppText>
        {keepsake ? <AppText variant="caption">선반 · {LETTER_ACTIVITIES[keepsake].keepsake}</AppText> : null}
        {placedCount > 0 ? <AppText variant="caption">{draft ? '저장하면 ' : ''}쉴 때 마음 온도 +{placedCount}</AppText> : null}
        {notice ? <AppText variant="bodyStrong" accessibilityLiveRegion="polite" style={styles.notice}>{notice}</AppText> : null}
        {draft ? (
          <View style={styles.placementPanel}>
            <SeniorButton testID="house-save-layout" label="배치 저장" variant="primary" onPress={saveLayout} />
            <View style={stackShop ? styles.editActions : styles.editActionsRow}>
              {draft.previous ? <SeniorButton testID="house-undo-preview" label="한 단계 되돌리기" variant="secondary"
                fullWidth={stackShop} style={stackShop ? undefined : styles.editAction} onPress={undoPreview} /> : null}
              <SeniorButton testID="house-cancel-preview" label="미리보기 취소" variant="secondary"
                fullWidth={stackShop} style={stackShop ? undefined : styles.editAction}
                onPress={() => { setDraft(null); setSlot(null); setNotice('저장된 방 배치로 돌아왔어요.'); }} />
            </View>
          </View>
        ) : null}
      </View>

      {slot !== null ? (
        <View style={styles.placementPanel}>
          <SectionHeader title={`${slot + 1}번 칸에 놓을 가구`} description="가구를 고르면 방에서 배치를 미리 볼 수 있어요." />
          {life.ownedFurniture.length === 0 ? <AppText variant="body">아직 가진 가구가 없어요. 아래 장터에서 들여 보세요.</AppText> : null}
          {life.ownedFurniture.map((id) => {
            const currentSlot = shownLife.houseSlots.indexOf(id);
            const label = currentSlot === slot ? `${FURNITURE[id].name} · 이 칸에 있음` : currentSlot >= 0
              ? `${FURNITURE[id].name} · ${currentSlot + 1}번 칸에서 옮기기` : `${FURNITURE[id].name} 놓기`;
            return <SeniorButton key={id} testID={`place-${id}`} label={label} variant="primary"
              disabled={currentSlot === slot} onPress={() => preview(id)} />;
          })}
          {shownLife.houseSlots[slot] ? <SeniorButton testID="house-preview-clear" label="칸 비우기" variant="secondary" onPress={() => preview(null)} /> : null}
          <SeniorButton label="가구 선택 닫기" variant="secondary" onPress={() => setSlot(null)} />
        </View>
      ) : null}

      <View style={styles.roomSection}>
        <SeniorButton
          testID="btn-house-meds"
          label={state.stats.dailyMedicationTaken ? '오늘 약 복용 완료 ✔' : '혈압약 챙겨 먹기'}
          variant={state.stats.dailyMedicationTaken ? 'secondary' : 'accent'}
          disabled={state.stats.dailyMedicationTaken}
          onPress={() => {
            setNotice(takeMedication()
              ? '약을 챙겨 드셨어요. 활력이 차오릅니다.'
              : '복약 기록을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
          }}
        />
        <ArcadeQuickSettings />
      </View>

      <SectionHeader title="마을 가구 장터" description={`가진 도토리 ${state.stats.acorns}개`} />
      <View style={styles.shop}>
        {FURNITURE_IDS.map((id) => {
          const owned = life.ownedFurniture.includes(id);
          const shortfall = Math.max(0, FURNITURE[id].price - state.stats.acorns);
          return (
            <View key={id} style={[styles.shopItem, stackShop && styles.wideShopItem]}>
              <Image source={FURNITURE_SPRITES[id]} style={styles.shopImage} contentFit="contain" />
              <AppText variant="bodyStrong" style={{ textAlign: 'center' }}>{FURNITURE[id].name}</AppText>
              <SeniorButton
                testID={`buy-${id}`}
                label={owned ? '가지고 있음 ✔' : `도토리 ${FURNITURE[id].price}개로 사기`}
                accessibilityLabel={owned ? `${FURNITURE[id].name}, 가지고 있음` : `${FURNITURE[id].name}, 도토리 ${FURNITURE[id].price}개${shortfall ? `, ${shortfall}개 부족` : ''}`}
                variant={owned ? 'secondary' : 'primary'}
                disabled={owned || shortfall > 0}
                onPress={() => buy(id)}
              />
              {!owned && shortfall > 0 ? <AppText variant="caption" style={styles.shortfall}>도토리 {shortfall}개 더 필요해요</AppText> : null}
            </View>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  roomSection: { gap: Spacing.sm },
  room: {
    alignSelf: 'center', width: '100%', maxWidth: 460,
    borderRadius: PixelRadius, overflow: 'hidden',
    backgroundColor: '#D9B98A', borderWidth: 4, borderColor: PixelPalette.wood,
  },
  roomBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  letterShelf: {
    position: 'absolute', top: '8%', right: '8%', borderBottomWidth: 4, borderBottomColor: PixelPalette.wood,
  },
  letterKeepsake: { width: 48, height: 48 },
  grid: {
    flexDirection: 'row', flexWrap: 'wrap', padding: Spacing.sm, paddingTop: '37%',
    gap: Spacing.sm, justifyContent: 'center',
  },
  slot: {
    width: '30%',
    aspectRatio: 1,
    minHeight: 88,
    borderRadius: PixelRadius,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySlot: { borderStyle: 'dashed', borderColor: PixelPalette.wood, backgroundColor: 'rgba(247, 239, 220, 0.52)' },
  slotPreview: { borderStyle: 'solid', borderColor: PixelPalette.wood, backgroundColor: 'rgba(255, 232, 169, 0.72)' },
  slotActive: { borderStyle: 'solid', borderColor: PixelPalette.pineDark, backgroundColor: 'rgba(247, 239, 220, 0.78)' },
  slotEmpty: { color: PixelPalette.ink, fontFamily: FontWeights.strong },
  slotNumber: { position: 'absolute', top: 3, left: 3, minWidth: 22, minHeight: 22, borderRadius: PixelRadius, backgroundColor: PixelPalette.hanji, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  slotNumberText: { color: PixelPalette.ink, fontFamily: FontWeights.strong },
  furniture: { width: '90%', height: '90%' },
  placementEffect: { position: 'absolute', left: '50%', top: '50%', marginLeft: -22.4, marginTop: -19.2 },
  notice: { color: '#0E5142' },
  placementPanel: {
    padding: Spacing.sm, gap: Spacing.sm, borderRadius: PixelRadius, borderWidth: 1,
    borderColor: PixelPalette.woodLight, backgroundColor: PixelPalette.hanji,
  },
  editActions: { gap: Spacing.sm },
  editActionsRow: { flexDirection: 'row', gap: Spacing.sm },
  editAction: { flex: 1 },
  shop: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, justifyContent: 'space-between' },
  shopItem: { width: '48%', gap: 4, padding: Spacing.sm, borderRadius: PixelRadius, backgroundColor: '#FBF6EA', borderWidth: 1, borderColor: '#D8C7A6' },
  wideShopItem: { width: '100%' },
  shopImage: { width: '100%', height: 96 },
  shortfall: { color: '#6E4228', textAlign: 'center' },
});
