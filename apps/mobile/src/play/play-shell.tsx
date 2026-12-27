/**
 * 마을 놀이 화면 공용 틀: 점수판, 3:4 놀이판(누르기·끌기), 느린 모드·행동 버튼, 결과 창.
 * 놀이판 안 좌표는 배경 원화 픽셀(180×240)이고, 화면 크기에 맞춘 배율(scale)을 자식에게 넘깁니다.
 */
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, ScrollView, StyleSheet, useWindowDimensions, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { RoundStarsView } from '@/arcade/round-stars-view';
import { GameIcon } from '@/components/game/game-icon';
import { PixelPanel } from '@/components/game/pixel-panel';
import { PixelBorder, PixelPalette } from '@/components/game/pixel-theme';
import { AppText, Screen, SeniorButton } from '@/components/ui';
import { LineHeights } from '@/constants/theme';
import { useAppState } from '@/hooks/use-app-state';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { todayKey } from '@/rpg/daily-reset';
import { useRpg } from '@/rpg/rpg-store';
import { storage } from '@/utils/storage';

import { SIDE_LAYOUT, usesSideLayout } from './play-layout';
import {
  MIN_REWARD_SCORE, PLAY_RECORDS_KEY, commitPlayRound, nextLowStreak, normalizePlayRecords, settlePlayRound, shouldSuggestEasy,
  type PlayGameId, type PlayRoundResult,
} from './play-rewards';

export const FIELD = { width: 180, height: 240 } as const;
const EASY_MODE_KEY = 'senior_club_play_easy_v1';
const MAX_FRAME_MS = 50;
const SPARK = require('../../assets/game/rpg/pixel/play/spark_good.png');
const FLASH = { width: 80, spark: 32, ms: 420 } as const;

export interface PlayOutcome extends PlayRoundResult {
  score: number;
  /** 이번 판까지의 최고 기록 */
  best: number;
  /** 보상이나 기록을 저장하지 못함 */
  saveFailed: boolean;
  /** 보상 기준에 못 미친 판이 이어진 횟수 */
  lowStreak: number;
}

/** 화면이 그려질 때마다 한 번씩 부릅니다(requestAnimationFrame). 멈춰 있던 시간은 한 프레임으로 칩니다. */
export function useFrameLoop(active: boolean, onFrame: (dtMs: number) => void) {
  const handler = useRef(onFrame);
  useEffect(() => {
    handler.current = onFrame;
  });
  useEffect(() => {
    if (!active) return undefined;
    let last: number | null = null;
    let frame = requestAnimationFrame(function tick(now: number) {
      const dtMs = last === null ? 16 : Math.min(MAX_FRAME_MS, now - last);
      last = now;
      handler.current(dtMs);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
}

function readRecords() {
  return normalizePlayRecords(storage.get<unknown>(PLAY_RECORDS_KEY, null));
}

/** 최고 기록과 한 판 정산(하루 상한 안에서 도토리·마음 온도 지급). */
export function usePlayRecords(game: PlayGameId) {
  const { applyLife } = useRpg();
  const [best, setBest] = useState(() => readRecords().best[game]);
  const lowStreak = useRef(0);

  const finish = useCallback((score: number): PlayOutcome => {
    const previous = readRecords();
    const result = settlePlayRound(previous, game, score, todayKey());
    // 오늘 받은 양을 먼저 저장한 뒤 보상을 줍니다(저장 실패로 상한을 넘기지 않게).
    const commit = commitPlayRound(previous, result, {
      save: (records) => storage.set(PLAY_RECORDS_KEY, records),
      pay: (acorns, warmth) => applyLife(({ life }) => ({ life, acorns, warmth })),
    });
    lowStreak.current = nextLowStreak(lowStreak.current, score);
    setBest(commit.records.best[game]);
    return { ...result, ...commit, score, best: commit.records.best[game], lowStreak: lowStreak.current };
  }, [applyLife, game]);

  return { best, finish };
}

/** 느린 모드. 고른 적이 없으면 낭독기·동작 줄이기 사용자에게는 켠 채로 시작합니다. */
export function useEasyMode(): [boolean, () => void] {
  const reduceMotion = useReduceMotion();
  const [screenReader, setScreenReader] = useState(false);
  const [choice, setChoice] = useState<boolean | null>(() => storage.get<boolean | null>(EASY_MODE_KEY, null));

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isScreenReaderEnabled().then((enabled) => { if (active) setScreenReader(enabled); }, () => undefined);
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  const easy = typeof choice === 'boolean' ? choice : screenReader || reduceMotion === true;
  const toggle = useCallback(() => {
    setChoice(!easy);
    try {
      storage.set(EASY_MODE_KEY, !easy);
    } catch {
      // 설정 저장에 실패해도 이번 놀이에는 그대로 적용됩니다.
    }
  }, [easy]);
  return [easy, toggle];
}

/**
 * 놀이 도중 뒤로가기 등으로 화면을 떠나면 그때까지의 점수로 정산합니다
 * (보상 기준을 넘겼으면 보상도, 최고 기록이면 기록도 남습니다).
 */
export function useSettleOnLeave(unsettled: () => number | null, finish: (score: number) => unknown) {
  const latest = useRef({ unsettled, finish });
  useEffect(() => {
    latest.current = { unsettled, finish };
  });
  useEffect(() => () => {
    const leaving = latest.current;
    const score = leaving.unsettled();
    if (score !== null) leaving.finish(score);
  }, []);
}

/** 놀이 중에 앱이 뒤로 가면 멈추고, 돌아와서 '이어서 하기'를 눌러야 다시 움직입니다. */
export function useBackgroundPause(running: boolean): [boolean, () => void] {
  const [paused, setPaused] = useState(false);
  const isRunning = useRef(running);
  useEffect(() => {
    isRunning.current = running;
  });
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && isRunning.current) setPaused(true);
    });
    return () => subscription.remove();
  }, []);
  return [paused && running, useCallback(() => setPaused(false), [])];
}

export interface PlayShellProps {
  testID: string;
  scoreLabel: string;
  bestLabel: string;
  /** 지금 할 일이나 방금 판정을 알려 주는 한 줄 */
  status: string;
  /** 점수판 오른쪽에 붙는 작은 정보(다음 돌 등) */
  aside?: ReactNode;
  easy: boolean;
  onToggleEasy: () => void;
  actionLabel: string;
  actionHint?: string;
  timingText?: string;
  timingActive?: boolean;
  /** 지금은 행동 버튼을 누를 수 없음(헛발 뒤 숨 고르기 등). 이유는 actionLabel과 status 글자로도 알립니다. */
  actionDisabled?: boolean;
  onAction: () => void;
  /** 놀이판을 누른 자리(원화 픽셀 x) */
  onFieldPress: (x: number) => void;
  onFieldMove?: (x: number) => void;
  /** 앱이 뒤로 갔다 와서 멈춰 있는 상태 */
  paused: boolean;
  onResume: () => void;
  outcome: PlayOutcome | null;
  /** 목표를 다 채워 '명인'으로 마무리한 판 */
  mastered: boolean;
  resultTitle: string;
  unit: string;
  onRetry: () => void;
  fieldColor?: string;
  children: (scale: number) => ReactNode;
}

/** side: 낮은 화면에서 놀이판 옆에 서는 좁은 점수판. 넘치는 글은 판 안에서 밀어 읽습니다. */
interface SideProps { side: boolean }

function PlayHud({ side, ...props }: SideProps & Pick<PlayShellProps, 'scoreLabel' | 'bestLabel' | 'status' | 'aside' | 'timingText'>) {
  const best = <AppText variant="caption" color={PixelPalette.inkSoft}>{props.bestLabel}</AppText>;
  const content = (
    <>
      <View style={[styles.hudRow, side && styles.sideHudRow]}>
        <View style={styles.hudScore} accessible accessibilityLabel={`${props.scoreLabel}, ${props.bestLabel}`}>
          <AppText variant={side ? 'key' : 'title'} color={PixelPalette.ink} style={styles.tabular} numberOfLines={side ? undefined : 1}>{props.scoreLabel}</AppText>
          {side ? null : best}
        </View>
        {props.aside}
      </View>
      <AppText variant="body" color={PixelPalette.ink} accessibilityLiveRegion={props.timingText ? 'none' : 'polite'}>{props.status}</AppText>
      {side ? best : null}
    </>
  );
  return (
    <PixelPanel decorated={false} style={[styles.hud, side && styles.sideHud]}>
      {side ? <ScrollView persistentScrollbar contentContainerStyle={styles.sideHudContent}>{content}</ScrollView> : content}
    </PixelPanel>
  );
}

/** 느린 모드 스위치와, 놀이판을 누르기 어려운 분을 위한 큰 행동 버튼(72dp). */
function PlayControls({ side, ...props }: SideProps & Pick<PlayShellProps, 'testID' | 'easy' | 'onToggleEasy' | 'actionLabel' | 'actionHint' | 'actionDisabled' | 'onAction' | 'outcome' | 'paused' | 'timingText'>) {
  const { fontScale } = useWindowDimensions();
  const { largeTextEnabled } = useAppState();
  const keyLineHeight = LineHeights[largeTextEnabled ? 'large' : 'standard'].key;
  // Leave room for a two-line cue at large font sizes so the board does not
  // move when the timing text changes.
  const timedHeight = Math.ceil(2.2 * keyLineHeight * Math.max(1, fontScale)) + 20;
  // 좁은 버튼에서는 바로 위 신호 줄과 같은 글을 되풀이하지 않습니다.
  const cue = side ? undefined : props.timingText;
  return (
    <View style={[styles.controls, side && styles.sideGap]}>
      <SeniorButton
        testID={`${props.testID}-easy`}
        label={props.easy ? '느린 모드 켜짐' : '느린 모드 꺼짐'}
        variant="secondary"
        fullWidth={false}
        accessibilityRole="switch"
        accessibilityLabel="느린 모드"
        accessibilityHint="천천히 움직이고, 누를 때를 화면 글자와 '지금' 안내로 알려 드립니다"
        accessibilityState={{ checked: props.easy }}
        onPress={props.onToggleEasy}
        style={[styles.easyButton, side && styles.sideButton]}
      />
      <SeniorButton
        testID={`${props.testID}-action`}
        label={cue ? `${props.actionLabel}\n${cue}` : props.actionLabel}
        accessibilityLabel={props.actionLabel}
        variant="accent"
        fullWidth={false}
        accessibilityHint={props.actionHint}
        disabled={props.outcome !== null || props.paused || props.actionDisabled}
        onPress={props.onAction}
        style={[styles.actionButton, cue ? { minHeight: Math.max(72, timedHeight) } : null, side && styles.sideButton]}
      />
    </View>
  );
}

export function PlayShell(props: PlayShellProps) {
  const { fontScale } = useWindowDimensions();
  const { largeTextEnabled } = useAppState();
  const [bodyHeight, setBodyHeight] = useState(0);
  const side = usesSideLayout(bodyHeight, fontScale * LineHeights[largeTextEnabled ? 'large' : 'standard'].body / LineHeights.standard.body);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const scale = Math.min(area.width / FIELD.width, area.height / FIELD.height);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setArea({ width, height });
  };
  const toX = (event: GestureResponderEvent) => event.nativeEvent.locationX / scale;
  const playing = props.outcome === null && !props.paused;
  const speakTimingCue = playing && Boolean(props.timingText) && props.timingActive === true;
  useEffect(() => {
    // A new timing window needs its own announcement even when the cue word repeats.
    if (speakTimingCue) AccessibilityInfo.announceForAccessibility('지금');
  }, [speakTimingCue]);

  return (
    <Screen testID={props.testID} scroll={false} contentContainerStyle={styles.screen}>
      <View style={[styles.body, side && styles.sideGap]} onLayout={(event) => setBodyHeight(event.nativeEvent.layout.height)}>
        <View style={[styles.board, side && styles.sideBoard]}>
          {/* Yoga는 처음 잰 flex 기준 길이를 재사용해, 세로로 쌓였을 때의 점수판 높이를 폭으로 씁니다. 배치가 바뀌면 새로 만듭니다. */}
          <PlayHud key={side ? 'side' : 'stacked'} {...props} side={side} />

          <View style={[styles.area, side && styles.sideArea]} onLayout={onLayout}>
            {scale > 0 ? (
              <View style={[styles.field, { width: FIELD.width * scale, height: FIELD.height * scale, backgroundColor: props.fieldColor ?? PixelPalette.hanjiShade }]}>
                <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
                  {props.children(scale)}
                </View>
                {/* 맨 위 투명 판이 터치를 받아, 누른 자리가 늘 놀이판 기준 좌표가 됩니다. */}
                <View
                  testID={`${props.testID}-field`}
                  style={StyleSheet.absoluteFill}
                  accessible={false}
                  onStartShouldSetResponder={() => playing}
                  onResponderGrant={(event) => props.onFieldPress(toX(event))}
                  onResponderMove={(event) => props.onFieldMove?.(toX(event))}
                />
              </View>
            ) : null}
          </View>
        </View>

        {props.timingText && playing ? (
          <View style={styles.timingRow}>
            <AppText variant="caption" color={PixelPalette.ink} align="center" selectable={false}
              importantForAccessibility="no">{props.timingText}</AppText>
          </View>
        ) : null}
        <PlayControls {...props} side={side} />
      </View>

      {props.outcome ? <PlayResult {...props} outcome={props.outcome} /> : null}
      {props.paused && !props.outcome ? <PlayPaused testID={props.testID} onResume={props.onResume} /> : null}
    </Screen>
  );
}

/** 잘 맞은 순간 그 자리에 잠깐 뜨는 판정 글자와 반짝임. 판정은 늘 글자로도 알려 줍니다. x·y는 원화 픽셀. */
export function PlayFlash({ label, sparkle, x, y, scale }: { label: string; sparkle: boolean; x: number; y: number; scale: number }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), FLASH.ms);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  const centre = Math.max(FLASH.width / 2, Math.min(FIELD.width - FLASH.width / 2, x));
  return (
    <View style={[styles.flash, { left: (centre - FLASH.width / 2) * scale, top: y * scale, width: FLASH.width * scale }]}>
      {sparkle ? <Image source={SPARK} style={{ width: FLASH.spark * scale, height: FLASH.spark * scale }} contentFit="fill" /> : null}
      <View style={styles.flashLabel}>
        <AppText variant="bodyStrong" color={PixelPalette.dialogueText}>{label}</AppText>
      </View>
    </View>
  );
}

function rewardNote(outcome: PlayOutcome, unit: string): string | null {
  if (outcome.saveFailed) return '기록을 저장하지 못해 이번 판 보상을 드리지 못했어요. 다시 해 보세요.';
  if (outcome.score < MIN_REWARD_SCORE) return `${MIN_REWARD_SCORE}${unit} 이상이면 도토리를 받아요.`;
  if (outcome.capReached) return '오늘 놀이 보상은 다 받았어요. 기록은 계속 남아요.';
  return null;
}

function PlayPaused({ testID, onResume }: { testID: string; onResume: () => void }) {
  return (
    <View style={styles.resultScrim} testID={`${testID}-paused`} accessibilityViewIsModal>
      <View style={styles.resultScroll}>
        <PixelPanel style={styles.result}>
          <AppText variant="sectionTitle" color={PixelPalette.ink} align="center">잠시 멈췄어요</AppText>
          <AppText variant="body" color={PixelPalette.inkSoft} align="center">준비되면 눌러서 이어 가세요. 점수는 그대로예요.</AppText>
          <SeniorButton testID={`${testID}-resume`} label="이어서 하기" onPress={onResume} />
        </PixelPanel>
      </View>
    </View>
  );
}

type PlayResultProps = Pick<PlayShellProps, 'testID' | 'resultTitle' | 'unit' | 'onRetry' | 'easy' | 'onToggleEasy' | 'mastered'> & { outcome: PlayOutcome };

function PlayResult({ outcome, resultTitle: title, unit, onRetry, testID, easy, onToggleEasy, mastered }: PlayResultProps) {
  const note = rewardNote(outcome, unit);
  const suggestEasy = shouldSuggestEasy(outcome.lowStreak, easy);
  const retryEasy = () => {
    onToggleEasy();
    onRetry();
  };
  const hasReward = outcome.acorns > 0 || outcome.warmth > 0;
  return (
    <View style={styles.resultScrim} testID={`${testID}-result`} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={styles.resultScroll} showsVerticalScrollIndicator={false}>
        <PixelPanel style={styles.result}>
          <RoundStarsView stars={outcome.stars} title={title} />
          {mastered ? (
            <AppText variant="sectionTitle" color={PixelPalette.ink} align="center">축하해요! 목표를 다 채워 명인이 됐어요.</AppText>
          ) : null}
          <AppText variant="key" color={PixelPalette.ink} align="center">
            {outcome.isNewBest ? `새 최고 기록! ${outcome.score}${unit}` : `이번 판 ${outcome.score}${unit} · 최고 ${outcome.best}${unit}`}
          </AppText>
          {hasReward ? (
            <View style={styles.rewardRow} accessible accessibilityLabel={`도토리 ${outcome.acorns}개, 마음 온도 ${outcome.warmth}도 받음`}>
              <GameIcon name="acorn" size={28} />
              <AppText variant="bodyStrong" color={PixelPalette.ink}>도토리 +{outcome.acorns}</AppText>
              <GameIcon name="heart" size={28} />
              <AppText variant="bodyStrong" color={PixelPalette.ink}>마음 온도 +{outcome.warmth}</AppText>
            </View>
          ) : null}
          {note ? <AppText variant="body" color={PixelPalette.inkSoft} align="center">{note}</AppText> : null}
          {suggestEasy ? (
            <>
              <AppText variant="body" color={PixelPalette.ink} align="center">
                느린 모드로 해 보시겠어요? 천천히 움직이고, 누를 때를 진동과 소리로 알려 줘요.
              </AppText>
              <SeniorButton testID={`${testID}-retry-easy`} label="느린 모드로 다시 하기" variant="accent" onPress={retryEasy} />
            </>
          ) : null}
          <SeniorButton testID={`${testID}-retry`} label="다시 하기" variant={suggestEasy ? 'secondary' : 'primary'} onPress={onRetry} />
        </PixelPanel>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: 10 },
  body: { flex: 1, gap: 10 },
  board: { flex: 1, gap: 10 },
  hud: { paddingVertical: 10, paddingHorizontal: 14, gap: 4 },
  hudRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  hudScore: { flexShrink: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  field: { overflow: 'hidden', borderWidth: PixelBorder.frame, borderColor: PixelPalette.outline, borderRadius: 2 },
  controls: { flexDirection: 'row', gap: 10 },
  easyButton: { flex: 1, minHeight: 72 },
  actionButton: { flex: 1.3, minHeight: 72 },
  timingRow: { backgroundColor: PixelPalette.hanjiShade },
  sideGap: { gap: SIDE_LAYOUT.gap },
  sideBoard: { flexDirection: 'row', gap: SIDE_LAYOUT.gap },
  sideHud: { flex: 1, paddingVertical: 6, paddingHorizontal: 6 },
  sideHudRow: { flexWrap: 'wrap', gap: 4 },
  sideHudContent: { gap: 4 },
  sideArea: { flex: SIDE_LAYOUT.fieldFlex },
  sideButton: {
    flex: 1, minHeight: SIDE_LAYOUT.buttonMinHeight,
    paddingHorizontal: SIDE_LAYOUT.buttonPaddingHorizontal, paddingVertical: SIDE_LAYOUT.buttonPaddingVertical,
  },
  resultScrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: `${PixelPalette.outline}99` },
  resultScroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  result: { gap: 12, alignItems: 'stretch' },
  flash: { position: 'absolute', alignItems: 'center' },
  flashLabel: { backgroundColor: PixelPalette.dialogue, borderColor: PixelPalette.gold, borderWidth: 2, borderRadius: 2, paddingHorizontal: 8, paddingVertical: 2 },
  rewardRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
