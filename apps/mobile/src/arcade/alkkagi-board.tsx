import { Image } from 'expo-image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';
import { FX_MANIFEST } from '@/fx/fx-manifest';
import { PixelFx } from '@/fx/pixel-fx';

import { ArcadeBoardRim } from './arcade-board-rim';
import type { AlkkagiStone } from './arcade-logic';
import {
  ALKKAGI_BOARD_SIZE, ALKKAGI_FRAME_MS, ALKKAGI_MAX_PULL, ALKKAGI_RADIUS,
  previewAlkkagiAim, pullPower, shotFromPull, type AlkkagiAim, type AlkkagiFirstHit, type AlkkagiHit, type AlkkagiShot,
} from './alkkagi-physics';
import { isDoubleKnockoutAim } from './alkkagi-tuning';

const MIN_TOUCH = 48;
/**
 * 돌 중심에서 이만큼(판 단위) 안을 눌러야 그 돌을 잡습니다. 돌보다 살짝만 넉넉해(지름 약 56dp)
 * 돌 위·아래 빈 판을 쓸어 넘기는 손가락은 돌을 잡지 않습니다.
 */
const GRAB_RADIUS = ALKKAGI_RADIUS * 1.1;
const AIM_DOT_GAP = 6;
/** 맞은 돌이 밀려 나갈 방향을 보여 주는 점 */
const TARGET_DOTS = 3;
const FADE_FRAMES = 6;
const IMPACT_SCALE = 0.42;
const MAX_IMPACTS = 4;

export interface AlkkagiPlayback {
  key: number;
  frames: AlkkagiStone[][];
  hits: AlkkagiHit[];
  playerRestFrame: number;
  aiStartFrame: number | null;
}

/** 화면(alkkagi-screen)이 정적 require 로 넘겨 주는 기존 픽셀 에셋 */
export interface AlkkagiBoardArt { board: number; blackStone: number; whiteStone: number }

export interface AlkkagiBoardProps {
  art: AlkkagiBoardArt;
  /** 판 한 변의 길이(dp) */
  size: number;
  /** 멈춰 있는 판의 상태 */
  stones: readonly AlkkagiStone[];
  /** 재생할 움직임. null 이면 stones 를 그대로 보여 줍니다. */
  playback: AlkkagiPlayback | null;
  /** true: 끌어서 튕기기 · false: 돌을 눌러 고르기(버튼으로 튕기기) */
  dragEnabled: boolean;
  locked: boolean;
  shooterId?: string;
  targetId?: string;
  celadon: boolean;
  /** 이야기 시련 돕기: 지금 조준으로 일석이조가 나오면 "일석이조 각"을 글자로 알려 줍니다. */
  doubleHint?: boolean;
  buttonAim: AlkkagiAim | null;
  buttonDoubleAngle: boolean;
  onSelectStone: (stone: AlkkagiStone) => void;
  onFlick: (shot: AlkkagiShot) => void;
  /** 끌기 시작/끝 — 끄는 동안 화면 스크롤을 잠급니다. */
  onDragChange: (dragging: boolean) => void;
  /** 짧게 당겼다 놓아 튕기기를 취소했을 때 */
  onDragCancel: () => void;
  onHit: () => void;
  onPlayerRest: () => void;
  onOpponentStart: () => void;
  onPlaybackDone: () => void;
}

interface Drag { stone: AlkkagiStone; pullX: number; pullY: number }

export function alkkagiAimLabel(aim: AlkkagiAim): string {
  if (aim.hit) {
    const id = aim.hit.targetId;
    return `${id.startsWith('p') ? '내 흑석 ★' : '상대 백석 ◎'}${id.slice(1)}에 먼저 닿을 수 있어요.`;
  }
  return aim.leavesBoard ? '내 돌이 판 밖으로 나갈 수 있어요.' : '다른 돌에 닿기 전에 멈춰요.';
}

/** 조준 점선은 첫 충돌, 정지 또는 판의 끝까지만 표시합니다. */
function aimDots(from: AlkkagiStone, aim: AlkkagiAim, unit: number) {
  const count = Math.round(aim.length / AIM_DOT_GAP);
  return Array.from({ length: count }, (_, index) => {
    const along = (aim.length * (index + 1)) / (count + 1);
    return { key: index, left: (from.x + aim.dirX * along) * unit, top: (from.y + aim.dirY * along) * unit };
  });
}

function targetDots(hit: AlkkagiFirstHit, stones: readonly AlkkagiStone[], unit: number) {
  const target = stones.find((stone) => stone.id === hit.targetId);
  if (!target) return [];
  return Array.from({ length: TARGET_DOTS }, (_, index) => {
    const along = ALKKAGI_RADIUS + (index + 1) * AIM_DOT_GAP;
    return { key: index, left: (target.x + hit.targetDirX * along) * unit, top: (target.y + hit.targetDirY * along) * unit };
  });
}

/** 재생 프레임을 돌마다 네이티브 드라이버용 보간 트랙으로 바꿉니다. */
function buildTracks(playback: AlkkagiPlayback, progress: Animated.Value, unit: number) {
  const inputRange = playback.frames.map((_, index) => index);
  return playback.frames[0].map((stone, index) => {
    const outAt = playback.frames.findIndex((frame) => !frame[index].alive);
    return {
      stone,
      x: progress.interpolate({ inputRange, outputRange: playback.frames.map((frame) => frame[index].x * unit) }),
      y: progress.interpolate({ inputRange, outputRange: playback.frames.map((frame) => frame[index].y * unit) }),
      opacity: progress.interpolate({
        inputRange,
        outputRange: inputRange.map((frame) => (outAt < 0 || frame < outAt ? 1 : Math.max(0, 1 - (frame - outAt + 1) / FADE_FRAMES))),
      }),
    };
  }).filter((track) => track.stone.alive);
}

function StoneFace({ stone, diameter, celadon, art }: { stone: AlkkagiStone; diameter: number; celadon: boolean; art: AlkkagiBoardArt }) {
  const mine = stone.owner === 'player';
  return (
    <>
      <Image source={mine ? art.blackStone : art.whiteStone} style={{ width: diameter, height: diameter }} contentFit="contain" />
      <AppText style={[styles.stoneLabel, mine ? styles.playerStoneLabel : styles.enemyStoneLabel]}>
        {mine ? '★' : '◎'}{stone.id.slice(1)}
      </AppText>
      {mine && celadon ? <View testID={`celadon-stone-decoration-${stone.id}`} style={styles.celadonStoneMark} /> : null}
    </>
  );
}

const BoardSurface = React.memo(function BoardSurface({ image }: { image: number }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false}>
      <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
      <View style={styles.woodTint} />
      {Array.from({ length: 9 }, (_, index) => (
        <React.Fragment key={index}>
          <View style={[styles.gridVertical, { left: `${10 + index * 10}%` }]} />
          <View style={[styles.gridHorizontal, { top: `${10 + index * 10}%` }]} />
        </React.Fragment>
      ))}
      <ArcadeBoardRim />
    </View>
  );
});

export function AlkkagiBoard(props: AlkkagiBoardProps) {
  const { art, size, stones, playback, dragEnabled, locked, shooterId, targetId, celadon, doubleHint = false, buttonAim, buttonDoubleAngle } = props;
  const unit = size / ALKKAGI_BOARD_SIZE;
  const diameter = ALKKAGI_RADIUS * 2 * unit;
  const touch = Math.max(MIN_TOUCH, diameter);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });
  const [progress] = useState(() => new Animated.Value(0));
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [impact, setImpact] = useState<{ key: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!playback) return undefined;
    const last = playback.frames.length - 1;
    progress.setValue(0);
    const timers = playback.hits.slice(0, MAX_IMPACTS * 2).map((hit, index) => setTimeout(() => {
      latest.current.onHit();
      if (index < MAX_IMPACTS) setImpact({ key: playback.key * 100 + index, x: hit.x, y: hit.y });
    }, hit.frame * ALKKAGI_FRAME_MS));
    if (playback.aiStartFrame !== null) {
      timers.push(setTimeout(() => latest.current.onPlayerRest(), playback.playerRestFrame * ALKKAGI_FRAME_MS));
      timers.push(setTimeout(() => latest.current.onOpponentStart(), playback.aiStartFrame * ALKKAGI_FRAME_MS));
    }
    const animation = Animated.timing(progress, {
      toValue: last, duration: last * ALKKAGI_FRAME_MS, easing: Easing.linear, useNativeDriver: true,
    });
    animation.start(({ finished }) => { if (finished) latest.current.onPlaybackDone(); });
    return () => {
      animation.stop();
      timers.forEach(clearTimeout);
    };
  }, [playback, progress]);

  const tracks = useMemo(() => (playback ? buildTracks(playback, progress, unit) : null), [playback, progress, unit]);

  // eslint-disable-next-line react-hooks/refs -- 렌더 중이 아니라 PanResponder 콜백에서만 ref를 읽습니다.
  const [responder] = useState(() => {
    const grab = (event: { nativeEvent: { locationX: number; locationY: number } }) => {
      const current = latest.current;
      if (!current.dragEnabled || current.locked || current.playback) return null;
      const scale = current.size / ALKKAGI_BOARD_SIZE;
      const x = event.nativeEvent.locationX / scale;
      const y = event.nativeEvent.locationY / scale;
      const near = current.stones
        .filter((stone) => stone.alive && stone.owner === 'player')
        .map((stone) => ({ stone, distance: Math.hypot(stone.x - x, stone.y - y) }))
        .filter((item) => item.distance <= GRAB_RADIUS)
        .sort((a, b) => a.distance - b.distance)[0];
      return near?.stone ?? null;
    };
    const update = (next: Drag | null) => {
      if ((next === null) !== (dragRef.current === null)) latest.current.onDragChange(next !== null);
      dragRef.current = next;
      setDrag(next);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: (event) => grab(event) !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const stone = grab(event);
        if (!stone) return;
        latest.current.onSelectStone(stone);
        update({ stone, pullX: 0, pullY: 0 });
      },
      onPanResponderMove: (_, gesture) => {
        const current = dragRef.current;
        if (!current) return;
        const scale = latest.current.size / ALKKAGI_BOARD_SIZE;
        update({ ...current, pullX: gesture.dx / scale, pullY: gesture.dy / scale });
      },
      onPanResponderRelease: () => {
        const current = dragRef.current;
        update(null);
        if (!current) return;
        const shot = shotFromPull(latest.current.stones, current.stone, current.pullX, current.pullY);
        if (shot) latest.current.onFlick(shot);
        else latest.current.onDragCancel();
      },
      onPanResponderTerminate: () => update(null),
    });
  });

  const shooter = stones.find((stone) => stone.id === shooterId && stone.alive);
  const dragPower = drag ? pullPower(drag.pullX, drag.pullY) : 0;
  const pullLength = drag ? Math.hypot(drag.pullX, drag.pullY) : 0;
  const dragShot = drag ? shotFromPull(stones, drag.stone, drag.pullX, drag.pullY) : null;
  const aimFrom = drag?.stone ?? shooter;
  const aim = drag
    ? dragShot && previewAlkkagiAim(stones, drag.stone, dragShot)
    : !dragEnabled && !playback && !locked ? buttonAim : null;
  const doubleAngle = drag
    ? doubleHint && Boolean(aim?.hit && isDoubleKnockoutAim(stones, drag.stone.id, aim.dirX, aim.dirY, dragPower))
    : Boolean(aim && buttonDoubleAngle);
  const pullScale = pullLength > ALKKAGI_MAX_PULL ? ALKKAGI_MAX_PULL / pullLength : 1;

  const stoneStyle = (stone: AlkkagiStone) => [
    { width: touch, height: touch, borderRadius: touch / 2 },
    styles.stoneBase,
    stone.owner === 'player' && celadon && styles.celadonStone,
    (drag ? drag.stone.id === stone.id : !dragEnabled && shooterId === stone.id) && styles.selectedShooterRing,
    !dragEnabled && !drag && targetId === stone.id && styles.selectedTargetRing,
  ];
  const stoneLabel = (stone: AlkkagiStone) => `${stone.owner === 'player' ? '내 흑석' : '상대 백석'} ${stone.id.slice(1)}번`;

  return (
    <View style={styles.boardAndPower}>
      <View
        testID="alkkagi-board"
        {...responder.panHandlers}
        accessibilityLabel={dragEnabled ? '알까기 바둑판. 내 흑석을 누른 채 뒤로 당겼다 놓으면 튕겨 나갑니다.' : '알까기 바둑판'}
        style={[styles.boardFrame, { width: size, height: size }]}>
        <View pointerEvents={dragEnabled ? 'none' : 'box-none'} style={StyleSheet.absoluteFill}>
          <BoardSurface image={art.board} />

          {aim && aimFrom ? aimDots(aimFrom, aim, unit).map((dot) => (
            <View key={`aim-${dot.key}`} testID={`alkkagi-aim-dot-${dot.key}`} pointerEvents="none" style={[styles.aimDot, { left: dot.left, top: dot.top }]} />
          )) : null}
          {aim?.hit ? (
            <>
              <View
                testID="alkkagi-aim-ghost"
                pointerEvents="none"
                style={[styles.aimGhost, { width: diameter, height: diameter, borderRadius: diameter / 2, left: aim.hit.x * unit - diameter / 2, top: aim.hit.y * unit - diameter / 2 }]}
              />
              {targetDots(aim.hit, stones, unit).map((dot) => (
                <View key={`push-${dot.key}`} testID={`alkkagi-aim-push-${dot.key}`} pointerEvents="none" style={[styles.pushDot, { left: dot.left, top: dot.top }]} />
              ))}
            </>
          ) : null}
          {aim && aimFrom && !aim.hit && !aim.leavesBoard ? (
            <View testID="alkkagi-aim-stop" pointerEvents="none" style={[styles.aimStop, {
              left: (aimFrom.x + aim.dirX * aim.length) * unit, top: (aimFrom.y + aim.dirY * aim.length) * unit,
            }]} />
          ) : null}
          {drag && pullLength > 0 ? (
            <View
              testID="alkkagi-pull-handle"
              pointerEvents="none"
              style={[styles.pullHandle, { left: (drag.stone.x + drag.pullX * pullScale) * unit, top: (drag.stone.y + drag.pullY * pullScale) * unit }]}
            />
          ) : null}

          {tracks ? tracks.map((track) => (
            <Animated.View
              key={track.stone.id}
              pointerEvents="none"
              style={[styles.stoneAnchor, { opacity: track.opacity, transform: [{ translateX: track.x }, { translateY: track.y }] }]}>
              <View style={[stoneStyle(track.stone), { marginLeft: -touch / 2, marginTop: -touch / 2 }]}>
                <StoneFace stone={track.stone} diameter={diameter} celadon={celadon} art={art} />
              </View>
            </Animated.View>
          )) : stones.filter((stone) => stone.alive).map((stone) => (
            <Pressable
              key={stone.id}
              testID={`alkkagi-stone-${stone.id}`}
              accessibilityRole="button"
              accessibilityLabel={stoneLabel(stone)}
              accessibilityState={{ selected: !dragEnabled && (shooterId === stone.id || targetId === stone.id) }}
              onPress={() => props.onSelectStone(stone)}
              style={[...stoneStyle(stone), { left: stone.x * unit - touch / 2, top: stone.y * unit - touch / 2 }]}>
              <StoneFace stone={stone} diameter={diameter} celadon={celadon} art={art} />
            </Pressable>
          ))}

          {impact ? (
            <PixelFx
              key={impact.key}
              name="impact"
              scale={IMPACT_SCALE}
              onDone={() => setImpact(null)}
              style={{
                position: 'absolute',
                left: impact.x * unit - (FX_MANIFEST.impact.frameWidth * IMPACT_SCALE) / 2,
                top: impact.y * unit - (FX_MANIFEST.impact.frameHeight * IMPACT_SCALE) / 2,
              }}
            />
          ) : null}
        </View>
      </View>
      {drag ? (
        <View testID="alkkagi-drag-power" style={styles.powerBadge} pointerEvents="none">
          <AppText variant="bodyStrong" style={styles.powerBadgeText}>
            {!dragShot ? '여기서 놓으면 취소 · 더 길게 당기면 튕겨요'
              : doubleAngle ? `★ 일석이조 각! 힘 ${Math.round(dragPower * 100)}% · 지금 놓으세요`
                : `힘 ${Math.round(dragPower * 100)}% · 놓으면 튕겨요`}
          </AppText>
          {aim && !doubleAngle ? <AppText variant="caption" style={styles.powerBadgeText}>{alkkagiAimLabel(aim)}</AppText> : null}
        </View>
      ) : doubleAngle ? (
        <View testID="alkkagi-double-hint" style={styles.powerBadge} pointerEvents="none">
          <AppText variant="bodyStrong" style={styles.powerBadgeText}>★ 일석이조 각!</AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  boardAndPower: { alignItems: 'center', gap: Spacing.xs },
  boardFrame: {
    borderRadius: PixelRadius,
    overflow: 'hidden',
    backgroundColor: '#D8B384',
    position: 'relative',
  },
  woodTint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(92, 54, 29, 0.17)' },
  gridVertical: { position: 'absolute', top: '10%', bottom: '10%', width: StyleSheet.hairlineWidth, backgroundColor: PixelPalette.ink },
  gridHorizontal: { position: 'absolute', left: '10%', right: '10%', height: StyleSheet.hairlineWidth, backgroundColor: PixelPalette.ink },
  stoneAnchor: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  stoneBase: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  stoneLabel: { position: 'absolute', fontSize: 12, lineHeight: 17, fontFamily: FontWeights.strong },
  playerStoneLabel: { color: '#FFF1C7' },
  enemyStoneLabel: { color: '#182620' },
  celadonStone: { borderWidth: 2, borderColor: '#87CFB9' },
  celadonStoneMark: {
    position: 'absolute', right: 6, top: 5, width: 8, height: 8,
    backgroundColor: '#DDF7EC', borderColor: '#176C62', borderWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  selectedShooterRing: { borderWidth: 3.5, borderColor: '#F0BF4F' },
  selectedTargetRing: { borderWidth: 3.5, borderColor: '#C2410C', borderStyle: 'dashed' },
  aimDot: {
    position: 'absolute', width: 10, height: 10, marginLeft: -5, marginTop: -5, borderRadius: 5,
    backgroundColor: '#FFE282', borderWidth: 2, borderColor: PixelPalette.outline,
  },
  aimGhost: { position: 'absolute', borderWidth: 2, borderStyle: 'dashed', borderColor: '#182620', backgroundColor: 'rgba(252, 249, 242, 0.35)' },
  aimStop: {
    position: 'absolute', width: 14, height: 14, marginLeft: -7, marginTop: -7,
    backgroundColor: '#F0BF4F', borderWidth: 2, borderColor: '#182620', transform: [{ rotate: '45deg' }],
  },
  pushDot: {
    position: 'absolute', width: 8, height: 8, marginLeft: -4, marginTop: -4,
    backgroundColor: '#C2410C', borderWidth: 1, borderColor: '#FCF9F2', transform: [{ rotate: '45deg' }],
  },
  pullHandle: {
    position: 'absolute', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11,
    borderWidth: 3, borderColor: '#182620', backgroundColor: 'rgba(252, 249, 242, 0.7)',
  },
  powerBadge: {
    alignSelf: 'stretch', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: PixelRadius, backgroundColor: PixelPalette.dialogue, borderWidth: 2, borderColor: PixelPalette.gold,
  },
  powerBadgeText: { color: PixelPalette.dialogueText, textAlign: 'center' },
});
