import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { pixelFrameStyle } from '@/components/game/pixel-panel';
import { PixelPalette } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';
import { FISH_SPRITES } from '@/rpg/rpg-sprites';

import { withObjectParticle } from '../josa';
import { FISH, FISH_CATCH_WINDOW_MS, FISHING_WATER_NAMES, type FishId, type FishingWater } from '../life';
import { driftingBobber, reelSignal, shadowPositions, type FishingOutcome, type FishingState, type Point, type ReelSignal } from './fishing';
import { PLAY_SPRITES } from './play-sprites';
import { useFishingGame, type CatchResult } from './use-fishing-game';

const BOBBER_DP = 48;
const SHADOW_W = 72;
const SHADOW_H = 36;
const WATER_ASPECT = 3 / 2;
const WATER_MAX_HEIGHT_RATIO = 0.26;
const WAIT_TEXT: Record<FishingWater, string> = {
  pond: '잔잔한 물 위의 찌를 바라보세요.',
  stream: '물길을 따라 찌가 흘러갑니다.',
  sea: '파도에 찌가 오르내립니다.',
};
const FISHING_BACKDROPS = { pond: PLAY_SPRITES.water, stream: PLAY_SPRITES.streamWater, sea: PLAY_SPRITES.shoreWater } as const;
/** gauge_frame.png(96×16)의 속 빈 자리: 가로 8~88, 세로 6~10 */
const GAUGE_INSET = { left: '8.33%', top: '37.5%', width: '83.34%', height: '25%' } as const;

const REEL_TEXT: Record<ReelSignal, string> = {
  struggle: '물고기가 버텨요! 손을 떼고 기다리세요',
  tight: '줄이 팽팽해요! 손을 살짝 떼세요',
  slack: '줄이 느슨해요! 꾹 눌러 감으세요',
  steady: '좋아요. 꾹 눌러 감으세요',
};
const LOST_TEXT: Record<Exclude<FishingOutcome, 'landed'>, string> = {
  missed: '아깝게 놓쳤어요. 물고기는 또 옵니다.',
  snapped: '줄이 끊어졌어요. 물고기가 버틸 때는 손을 떼 주세요.',
  escaped: '줄이 너무 풀려 달아났어요. 다음엔 꾹 눌러 감아 주세요.',
};

export interface FishingPanelProps {
  active: boolean;
  water: FishingWater;
  /** 낭독기·동작 줄이기: 버튼 두 번(던지기 → 당기기)으로 낚습니다. */
  simple: boolean;
  onLand: (fishId: FishId) => CatchResult;
  onUnsuccessful?: () => boolean;
  onNotice: (text: string) => void;
  onClose: () => void;
}

function headline(game: FishingState, simple: boolean, water: FishingWater): string {
  switch (game.phase) {
    case 'aim': return simple ? '찌를 던져 볼까요?' : '물 위를 눌러 찌를 던지세요';
    case 'wait': return simple ? '입질을 기다려요.' : WAIT_TEXT[water];
    case 'bite': return '찌가 쏙 들어갔어요! 천천히 당겨 보세요.';
    case 'reel': return REEL_TEXT[reelSignal(game) ?? 'steady'];
    default: return '';
  }
}

function hint(game: FishingState, simple: boolean): string | null {
  if (game.phase === 'aim') return simple ? '입질 안내가 뜨면 낚싯대를 당겨요.' : '물고기 그림자 가까이 던지면 입질이 빨리 와요.';
  if (game.phase === 'wait') return '찌가 쏙 들어갈 때까지 느긋하게 기다려요.';
  return null;
}

/** 낚시 전용 창: 물 위에 찌를 던지고, 입질에 챔질하고, 줄 힘을 보며 릴을 감습니다. */
export function FishingPanel({ active, water, simple, onLand, onUnsuccessful, onNotice, onClose }: FishingPanelProps) {
  const { height } = useWindowDimensions();
  const [notice, setNotice] = useState<string | null>(null);
  const { game, result, holding, hold, cast, pull, keep, again } = useFishingGame({
    active, water, simple, onLand, onUnsuccessful, onNotice: (text) => { setNotice(text); onNotice(text); },
  });
  const castAt = (spot: Point) => {
    setNotice(null);
    cast(spot);
  };
  const tip = game.phase === 'wait' && notice ? notice : hint(game, simple);

  return (
    <View testID="activity-fishing" style={[pixelFrameStyle, styles.panel, { maxHeight: height * 0.6 }]}
      onStartShouldSetResponder={() => true}>
      <ScrollView style={styles.sceneScroll} contentContainerStyle={styles.sceneContent}>
        <AppText variant="caption" style={styles.body}>{FISHING_WATER_NAMES[water]} 낚시</AppText>
        {game.phase === 'done' ? (
          <>
            <FishingResult outcome={game.outcome} fishId={game.fishId} result={result} />
            {!game.fishId && (onUnsuccessful || result) ? (
              <AppText variant="body" style={styles.body} accessibilityLiveRegion="polite">
                {result?.saved ? '빈손으로 보낸 시간도 편지에 남겼어요.' : '편지에 이 시간을 남기지 못했어요. 다시 저장할 수 있어요.'}
              </AppText>
            ) : null}
          </>
        ) : (
          <>
            <AppText variant="sectionTitle" accessibilityLiveRegion="polite" style={styles.title}>{headline(game, simple, water)}</AppText>
            <Water game={game} water={water} simple={simple} onSpot={game.phase === 'aim' ? castAt : pull} />
            {tip ? (
              <AppText variant="body" accessibilityLiveRegion={game.phase === 'wait' && notice ? 'polite' : 'none'} style={styles.body}>{tip}</AppText>
            ) : null}
          </>
        )}
      </ScrollView>
      <View style={styles.controls}>
        {game.phase === 'aim' && simple ? (
          <SeniorButton testID="btn-cast-line" label="찌 던지기" variant="accent" onPress={() => castAt({ x: 0.5, y: 0.5 })} />
        ) : null}
        {game.phase === 'wait' || game.phase === 'bite' ? (
          <SeniorButton testID="btn-pull-line" label="낚싯대 당기기" variant={game.phase === 'bite' ? 'accent' : 'primary'} onPress={pull} />
        ) : null}
        {game.phase === 'reel' ? (
          <>
            <ReelGauge game={game} />
            <ReelButton progress={game.progress} holding={holding} simple={simple} onHold={hold} />
          </>
        ) : null}
        {game.phase === 'done' ? (
          game.fishId && !result?.saved
            ? <SeniorButton testID="btn-keep-fish" label="다시 담기" variant="accent" onPress={keep} />
            : onUnsuccessful && !result?.saved
              ? <SeniorButton testID="btn-save-fishing-letter" label="편지 기록 다시 저장" variant="accent" onPress={keep} />
            : <SeniorButton testID="btn-cast-again" label="한 번 더 던지기" variant="primary" onPress={again} />
        ) : null}
        <SeniorButton testID="btn-end-activity" label="낚시 닫기" variant="secondary" onPress={onClose} />
      </View>
    </View>
  );
}

function Water({ game, water, simple, onSpot }: { game: Exclude<FishingState, { phase: 'done' }>; water: FishingWater; simple: boolean; onSpot: (spot: Point) => void }) {
  const { height: windowHeight } = useWindowDimensions();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const clock = simple ? 0 : game.clockMs;
  const pressable = !simple && game.phase !== 'reel';
  return (
    <View style={[styles.water, { maxHeight: windowHeight * WATER_MAX_HEIGHT_RATIO }]}>
      <Pressable
        testID="fishing-water"
        disabled={!pressable}
        accessible={pressable}
        importantForAccessibility={pressable ? 'auto' : 'no-hide-descendants'}
        accessibilityRole="button"
        accessibilityLabel={`${FISHING_WATER_NAMES[water]}. ${game.phase === 'aim' ? '누르면 그 자리에 찌를 던집니다' : '누르면 낚싯대를 당깁니다'}`}
        onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        onPress={(event) => {
          if (size.width > 0 && size.height > 0) onSpot({ x: event.nativeEvent.locationX / size.width, y: event.nativeEvent.locationY / size.height });
        }}
        style={styles.waterSurface}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={FISHING_BACKDROPS[water]} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
          {size.width > 0 && game.phase !== 'reel' ? shadowPositions(clock, water).map((shadow, index) => (
            <Image key={index} source={PLAY_SPRITES.shadow} contentFit="contain" accessible={false}
              style={[styles.shadow, {
                left: shadow.x * size.width - SHADOW_W / 2, top: shadow.y * size.height - SHADOW_H / 2,
                transform: [{ scaleX: shadow.facingLeft ? 1 : -1 }],
              }]} />
          )) : null}
          {size.width > 0 && game.phase !== 'aim' ? <Bobber game={game} water={water} simple={simple} size={size} /> : null}
        </View>
      </Pressable>
    </View>
  );
}

function Bobber({ game, water, simple, size }: {
  game: Exclude<FishingState, { phase: 'aim' | 'done' }>; water: FishingWater; simple: boolean; size: { width: number; height: number };
}) {
  const reeling = game.phase === 'reel';
  // 릴을 감을수록 찌가 물가(아래쪽 가운데)로 끌려옵니다.
  const pull = reeling ? game.progress : 0;
  const spot = game.phase === 'wait' && !simple ? driftingBobber(game.cast, game.clockMs - game.castAtMs, water) : game.cast;
  const wave = simple ? 0 : Math.sin(game.clockMs / 140);
  const tugging = game.phase === 'bite' || (reeling && game.struggleLeftMs > 0);
  const x = (spot.x + (0.5 - spot.x) * pull) * size.width;
  const y = (spot.y + (0.9 - spot.y) * pull) * size.height;
  const dip = tugging ? 8 + wave * 2 : 0;
  const waveAge = game.phase === 'bite' ? FISH_CATCH_WINDOW_MS - game.windowLeftMs : 0;
  const ripple = simple ? 0.22 : waveAge % 1100 / 1100;
  const rippleWidth = 28 + ripple * 40;
  return (
    <>
      {game.phase === 'bite' ? (
        <View testID="fishing-bite-ripple" style={[styles.ripple, {
          width: rippleWidth, height: rippleWidth * 0.44, left: x - rippleWidth / 2, top: y - rippleWidth * 0.22,
          opacity: 1 - ripple * 0.85,
        }]} pointerEvents="none" accessible={false} />
      ) : null}
      {reeling ? (
        <>
          <Image source={PLAY_SPRITES.shadow} contentFit="contain" accessible={false}
            style={[styles.shadow, { left: x - SHADOW_W / 2 + (tugging ? wave * 6 : 0), top: y - SHADOW_H / 2 + 14 }]} />
          <FishingLine bobber={{ x, y: y + dip }} bank={{ x: size.width / 2, y: size.height }} tension={game.tension} />
        </>
      ) : null}
      <Image source={PLAY_SPRITES.bobber} contentFit="contain" pointerEvents="none" accessible={false}
        style={[styles.bobber, {
          left: x - BOBBER_DP / 2,
          top: y - BOBBER_DP / 2,
          transform: tugging
            ? [{ translateY: dip }, { rotate: `${-12 + wave * 5}deg` }]
            : undefined,
        }]} />
    </>
  );
}

function FishingLine({ bobber, bank, tension }: { bobber: Point; bank: Point; tension: number }) {
  const slack = (1 - tension) * 12;
  const middle = { x: (bobber.x + bank.x) / 2 + slack, y: (bobber.y + bank.y) / 2 };
  return (
    <>
      <LineSegment from={bobber} to={middle} />
      <LineSegment from={middle} to={bank} />
    </>
  );
}

function LineSegment({ from, to }: { from: Point; to: Point }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const width = Math.hypot(dx, dy);
  return <View pointerEvents="none" accessible={false} style={[styles.line, {
    width, left: (from.x + to.x - width) / 2, top: (from.y + to.y) / 2 - 1,
    transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
  }]} />;
}

function ReelGauge({ game }: { game: Extract<FishingState, { phase: 'reel' }> }) {
  const signal = reelSignal(game) ?? 'steady';
  const percent = Math.round(game.tension * 100);
  const fillColor = signal === 'struggle' || signal === 'tight' ? PixelPalette.persimmon : signal === 'slack' ? PixelPalette.gold : PixelPalette.pine;
  return (
    <View style={styles.gaugeRow}>
      <AppText variant="bodyStrong" style={styles.body}>줄 힘</AppText>
      <View style={styles.gauge} accessible accessibilityRole="progressbar" accessibilityLabel="줄 힘"
        accessibilityValue={{ min: 0, max: 100, now: percent }}>
        <View style={[styles.gaugeTrack, GAUGE_INSET]}>
          <View style={{ width: `${percent}%`, height: '100%', backgroundColor: fillColor }} />
        </View>
        <Image source={PLAY_SPRITES.gauge} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
      </View>
    </View>
  );
}

function ReelButton({ progress, holding, simple, onHold }: { progress: number; holding: boolean; simple: boolean; onHold: (on: boolean) => void }) {
  const percent = Math.round(progress * 100);
  return (
    <Pressable
      testID="btn-reel"
      accessibilityRole="button"
      accessibilityLabel={`릴 감기. 누르고 있으면 감깁니다. ${percent}퍼센트 끌어왔어요`}
      onPressIn={() => onHold(true)}
      onPressOut={() => onHold(false)}
      style={[styles.reelButton, holding && styles.reelButtonHeld]}>
      <Image source={PLAY_SPRITES.reel} contentFit="contain" accessible={false}
        style={[styles.reelIcon, !simple && { transform: [{ rotate: `${Math.round(progress * 1440)}deg` }] }]} />
      <AppText variant="button" style={styles.reelLabel}>{holding ? `감는 중… ${percent}%` : `꾹 눌러 감기 · ${percent}%`}</AppText>
    </Pressable>
  );
}

function FishingResult({ outcome, fishId, result }: {
  outcome: FishingOutcome; fishId: FishId | null; result: CatchResult | null;
}) {
  const fish = FISH.find((candidate) => candidate.id === fishId);
  if (!fish || outcome !== 'landed') {
    return (
      <AppText variant="sectionTitle" accessibilityLiveRegion="polite" style={styles.title}>{LOST_TEXT[outcome === 'landed' ? 'missed' : outcome]}</AppText>
    );
  }
  const saved = result?.saved === true;
  return (
    <View style={styles.resultRow}>
      <View style={styles.fishBox}>
        <Image source={FISH_SPRITES[fish.id]} style={styles.fish} contentFit="contain" accessible={false} />
        {saved ? <Image source={PLAY_SPRITES.spark} style={styles.spark} contentFit="contain" accessible={false} /> : null}
      </View>
      <AppText variant="sectionTitle" accessibilityLiveRegion="polite" style={styles.title}>
        {saved
          ? `${withObjectParticle(fish.name)} 낚았어요! 도토리 +${fish.acorns}${result?.isNew ? ' · 도감에 새로 등록!' : ''}`
          : `${withObjectParticle(fish.name)} 낚았지만 아직 담지 못했어요.`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: Spacing.sm, padding: Spacing.md },
  sceneScroll: { flexGrow: 0, flexShrink: 1 },
  sceneContent: { gap: Spacing.sm },
  controls: { gap: Spacing.sm },
  title: { flexShrink: 1, color: PixelPalette.ink, fontFamily: FontWeights.strong },
  body: { color: PixelPalette.ink },
  water: {
    width: '100%', aspectRatio: WATER_ASPECT, alignSelf: 'center', overflow: 'hidden',
    borderWidth: 3, borderColor: PixelPalette.outline, borderRadius: 2, backgroundColor: '#3F8F92',
  },
  waterSurface: { flex: 1 },
  shadow: { position: 'absolute', width: SHADOW_W, height: SHADOW_H, opacity: 0.8 },
  bobber: { position: 'absolute', width: BOBBER_DP, height: BOBBER_DP },
  ripple: { position: 'absolute', borderRadius: '50%', borderWidth: 2, borderColor: PixelPalette.dialogueText },
  line: { position: 'absolute', height: 2, backgroundColor: 'rgba(255, 248, 231, 0.8)' },
  gaugeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  gauge: { flex: 1, aspectRatio: 6, maxHeight: 56 },
  gaugeTrack: { position: 'absolute', backgroundColor: PixelPalette.hanjiShade },
  reelButton: {
    minHeight: 88, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md,
    paddingHorizontal: Spacing.md, borderRadius: 2, borderWidth: 3, borderColor: PixelPalette.outline,
    backgroundColor: PixelPalette.persimmon, boxShadow: `inset 0 -5px 0 ${PixelPalette.persimmonDark}`,
  },
  reelButtonHeld: { boxShadow: `inset 0 -2px 0 ${PixelPalette.persimmonDark}`, transform: [{ translateY: 3 }] },
  reelIcon: { width: 56, height: 56 },
  reelLabel: { color: PixelPalette.dialogueText },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  fishBox: { width: 72, height: 72 },
  fish: { width: 72, height: 72 },
  spark: { position: 'absolute', right: -8, top: -8, width: 32, height: 32 },
});
