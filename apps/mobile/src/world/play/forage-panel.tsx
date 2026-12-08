import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import { useArcade } from '@/arcade/arcade-store';
import { playSfx } from '@/audio/sound-manager';
import { GameIcon } from '@/components/game/game-icon';
import { pixelFrameStyle } from '@/components/game/pixel-panel';
import { PixelPalette } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';
import { FORAGE_SPRITES, TILE_SPRITES } from '@/rpg/rpg-sprites';

import type { ForageId } from '../explore';
import { withObjectParticle } from '../josa';
import { BONUS_ACORNS, bushAt, clearBush, createForageRound, rubStrokes, strokeBush, type Bush, type BushContent, type ForageRound } from './forage-play';
import { PLAY_SPRITES } from './play-sprites';

const FORAGE_THEMES = {
  woods: {
    cover: PLAY_SPRITES.bush, fieldColor: '#5E8F52',
    spot: '풀숲', marked: '바스락거리는 풀숲', cue: '바스락', description: '바스락거려요',
    empty: '빈 덤불', emptyNotice: '빈 덤불이에요.',
    action: '풀잎을 헤쳐 보세요', title: '풀숲 살피기',
  },
  beach: {
    cover: PLAY_SPRITES.sandMound, fieldColor: '#E7C58B',
    spot: '모래 더미', marked: '반짝이는 모래 더미', cue: '반짝', description: '반짝여요',
    empty: '빈 모래 더미', emptyNotice: '모래 더미가 비어 있어요.',
    action: '모래를 걷어 보세요', title: '모래밭 살피기',
  },
};
type ForageTheme = (typeof FORAGE_THEMES)[keyof typeof FORAGE_THEMES];

export type ForageCollectResult = { saved: false } | { saved: true; isNew: boolean; acorns: number };

export interface ForagePanelProps {
  itemId: ForageId;
  itemName: string;
  beach: boolean;
  active: boolean;
  /** 낭독기·동작 줄이기: 덤불 버튼을 한 번 누르면 바로 헤칩니다. */
  simple: boolean;
  onCollect: (bonusAcorns: number) => ForageCollectResult;
  onClose: () => void;
}

function headline(round: ForageRound, opened: BushContent | null, result: ForageCollectResult | null, itemName: string, simple: boolean, theme: ForageTheme): string {
  if (round.found) return result?.saved ? `${withObjectParticle(itemName)} 찾았어요!` : `${withObjectParticle(itemName)} 찾았지만 아직 담지 못했어요.`;
  if (opened === 'bonus') return '도토리 더미를 찾았어요! 채집물을 찾으면 함께 담아요.';
  if (opened === 'empty') return `${theme.emptyNotice} ${withObjectParticle(theme.marked)} 찾아보세요.`;
  return `${withObjectParticle(theme.marked)} ${simple ? '눌러' : '문질러'} ${theme.action}`;
}

/** 표시가 있는 풀숲이나 모래 더미를 헤쳐 채집물을 찾습니다. */
export function ForagePanel({ itemId, itemName, beach, active, simple, onCollect, onClose }: ForagePanelProps) {
  const { state: arcade, triggerHaptic } = useArcade();
  const surface = beach ? 'beach' : 'woods';
  const theme = FORAGE_THEMES[surface];
  const ground = beach ? TILE_SPRITES.sand : TILE_SPRITES.forest;
  const { height } = useWindowDimensions();
  const cellHeight = Math.min(104, Math.max(68, Math.floor(height * 0.126)));
  const [round, setRound] = useState(() => createForageRound(Math.random, surface));
  const [opened, setOpened] = useState<BushContent | null>(null);
  const [result, setResult] = useState<ForageCollectResult | null>(null);
  const resultRef = useRef<ForageCollectResult | null>(null);
  const roundRef = useRef(round);
  const breeze = useSharedValue(0);
  const animated = active && !simple && !round.found;
  useEffect(() => {
    if (animated) breeze.set(withRepeat(withTiming(1, { duration: 1200 }), -1, true));
    else breeze.set(0);
    return () => cancelAnimation(breeze);
  }, [animated, breeze]);

  const collect = (bonusAcorns: number) => {
    if (!active || resultRef.current?.saved) return;
    const next = onCollect(bonusAcorns);
    resultRef.current = next;
    setResult(next);
  };
  const apply = (next: ForageRound, index: number) => {
    const prev = roundRef.current;
    if (!active || next === prev) return;
    roundRef.current = next;
    setRound(next);
    playSfx('tileMatch', arcade.soundEnabled);
    if (next.bushes[index].cover > 0) return;
    triggerHaptic('light');
    setOpened(next.bushes[index].content);
    if (next.found) collect(next.bonusAcorns);
  };

  return (
    <View testID="activity-forage" style={[pixelFrameStyle, styles.panel]} onStartShouldSetResponder={() => true}>
      <AppText variant="caption" style={styles.body}>{theme.title}</AppText>
      <AppText variant="sectionTitle" accessibilityLiveRegion="polite" style={styles.title}>{headline(round, opened, result, itemName, simple, theme)}</AppText>
      {round.found ? (
        <View style={styles.result}>
          <Image source={FORAGE_SPRITES[itemId]} style={styles.resultImage} contentFit="contain" accessible={false} />
          <View style={styles.resultDetails}>
            <AppText variant="bodyStrong" style={styles.body}>{itemName}</AppText>
            {result?.saved ? (
              <AppText variant="body" style={styles.body}>
                도토리 +{result.acorns}{round.bonusAcorns ? ` · 더미 +${round.bonusAcorns} 포함` : ''}
                {result.isNew ? ' · 도감에 새로 등록' : ''}
              </AppText>
            ) : <AppText variant="body" style={styles.body}>다시 담기를 눌러 저장할 수 있어요.</AppText>}
          </View>
        </View>
      ) : (
        <View style={[styles.fieldFrame, { backgroundColor: theme.fieldColor }]}>
          <Image source={ground} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} pointerEvents="none" />
          {simple ? (
            <View style={styles.field}>
              {round.bushes.map((bush, index) => (
                <Pressable key={index} testID={`forage-bush-${index}`} accessibilityRole="button"
                  accessibilityLabel={bushLabel(bush, index, theme)} accessibilityState={{ disabled: bush.cover === 0 || !active }}
                  disabled={bush.cover === 0 || !active} style={[styles.cell, { height: cellHeight }]}
                  onPress={() => apply(clearBush(roundRef.current, index), index)}>
                  <BushCell bush={bush} theme={theme} height={cellHeight} breeze={null} />
                </Pressable>
              ))}
            </View>
          ) : (
            <RubField round={round} breeze={animated ? breeze : null} beach={beach} theme={theme} cellHeight={cellHeight}
              onStroke={(index, strokes) => apply(strokeBush(roundRef.current, index, strokes), index)} />
          )}
        </View>
      )}
      {!round.found ? <View style={styles.basketRow}>
        <Image source={PLAY_SPRITES.basket} style={styles.basket} contentFit="contain" accessible={false} />
        <AppText variant="body" style={styles.basketText}>
          {round.bonusAcorns > 0 ? `도토리 ${round.bonusAcorns}개를 함께 담을 수 있어요.` : '서두르지 않아도 돼요.'}
        </AppText>
      </View> : null}
      {round.found && !result?.saved ? (
        <SeniorButton testID="btn-keep-forage" label="다시 담기" variant="accent" onPress={() => collect(roundRef.current.bonusAcorns)} />
      ) : null}
      <SeniorButton testID="btn-end-activity" label={result?.saved ? '바구니 닫기' : '그만하기'} variant="secondary" onPress={onClose} />
    </View>
  );
}

function bushLabel(bush: Bush, index: number, theme: ForageTheme): string {
  const location = `${index + 1}번 ${theme.spot}`;
  if (bush.cover > 0) return bush.rustles ? `${location}, ${theme.description}` : location;
  return `${location}, ${bush.content === 'bonus' ? '도토리 더미' : theme.empty}`;
}

/** 손가락으로 문지르거나 톡톡 두드려 헤치는 채집 놀이판. */
function RubField({ round, breeze, beach, theme, cellHeight, onStroke }: {
  round: ForageRound; breeze: SharedValue<number> | null; beach: boolean; theme: ForageTheme;
  cellHeight: number; onStroke: (index: number, strokes: number) => void;
}) {
  const size = useRef({ width: 0, height: 0 });
  const last = useRef<{ x: number; y: number; index: number; carryDp: number } | null>(null);
  const locate = (event: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = event.nativeEvent;
    return { x, y, index: bushAt(x, y, size.current.width, size.current.height) };
  };
  return (
    <View
      testID="forage-field"
      style={styles.field}
      onLayout={(event) => { size.current = { width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height }; }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(event) => {
        const touch = locate(event);
        last.current = { ...touch, carryDp: 0 };
        onStroke(touch.index, 1);
      }}
      onResponderMove={(event) => {
        const touch = locate(event);
        const previous = last.current;
        if (!previous || previous.index !== touch.index) {
          last.current = { ...touch, carryDp: 0 };
          return;
        }
        const rubbed = rubStrokes(previous.carryDp, Math.hypot(touch.x - previous.x, touch.y - previous.y));
        last.current = { ...touch, carryDp: rubbed.carryDp };
        if (rubbed.strokes > 0) onStroke(touch.index, rubbed.strokes);
      }}
      onResponderRelease={() => { last.current = null; }}
      onResponderTerminate={() => { last.current = null; }}>
      {round.bushes.map((bush, index) => (
        <View key={index} style={[styles.cell, { height: cellHeight }]} pointerEvents="none">
          <BushCell bush={bush} theme={theme} height={cellHeight} breeze={bush.rustles ? breeze : null} beach={beach} />
        </View>
      ))}
    </View>
  );
}

function BushCell({ bush, theme, height, breeze, beach = false }: {
  bush: Bush; theme: ForageTheme; height: number; breeze: SharedValue<number> | null; beach?: boolean;
}) {
  const drift = useAnimatedStyle(() => {
    const wave = breeze ? (breeze.get() - 0.5) * 2 : 0;
    return { transform: [{ translateY: beach ? wave * 2 : 0 }, { rotate: `${beach ? 0 : wave * 4}deg` }] };
  });
  if (bush.cover > 0) {
    const cleared = 1 - bush.cover / bush.fullCover;
    const size = Math.floor(height * 0.72);
    return (
      <>
        <Animated.View style={drift}>
          <Image source={theme.cover} contentFit="contain" accessible={false}
            style={{ width: size, height: size, opacity: 1 - (beach ? cleared * 0.4 : 0), transform: [{ scale: 1 - cleared * 0.4 }] }} />
        </Animated.View>
        {cleared > 0 ? (
          <View style={styles.brushTrack} accessible={false} pointerEvents="none">
            <View style={[styles.brushFill, { width: `${Math.round(cleared * 100)}%` }]} />
          </View>
        ) : bush.rustles ? (
          <AppText variant="caption" style={styles.cellLabel}>{theme.cue}</AppText>
        ) : null}
      </>
    );
  }
  return (
    <>
      <View style={styles.foundSlot}>{bush.content === 'bonus' ? <GameIcon name="acorn" size={35} /> : null}</View>
      <AppText variant="caption" style={styles.cellLabel}>{bush.content === 'bonus' ? `도토리 +${BONUS_ACORNS}` : '비어 있음'}</AppText>
    </>
  );
}

const styles = StyleSheet.create({
  panel: { gap: Spacing.sm, padding: Spacing.md },
  title: { color: PixelPalette.ink, fontFamily: FontWeights.strong },
  body: { color: PixelPalette.ink },
  fieldFrame: {
    overflow: 'hidden', borderWidth: 3, borderColor: PixelPalette.outline, borderRadius: 2,
  },
  field: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '33.33%', alignItems: 'center', justifyContent: 'center' },
  foundSlot: { marginBottom: 20, alignItems: 'center', justifyContent: 'center' },
  brushTrack: {
    position: 'absolute', bottom: 5, width: '70%', height: 8, overflow: 'hidden', borderWidth: 1,
    borderColor: PixelPalette.outline, backgroundColor: PixelPalette.hanjiShade,
  },
  brushFill: { height: '100%', backgroundColor: PixelPalette.pine },
  cellLabel: {
    position: 'absolute', bottom: 2, paddingHorizontal: 6, color: PixelPalette.ink,
    backgroundColor: 'rgba(247, 239, 220, 0.9)', borderRadius: 2, overflow: 'hidden',
  },
  basketRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  basket: { width: 48, height: 48 },
  basketText: { flex: 1, color: PixelPalette.ink },
  result: {
    flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', padding: Spacing.sm,
    borderColor: PixelPalette.woodLight, borderWidth: 1, borderRadius: 2, backgroundColor: PixelPalette.hanji,
  },
  resultImage: { width: 72, height: 72 },
  resultDetails: { flex: 1, gap: Spacing.xs },
});
