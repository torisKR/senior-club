import { Image, type ImageProps } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import React, { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, Card, Screen, SeniorButton } from '@/components/ui';
import { FontWeights, Layout, LineHeights, Radius, Spacing } from '@/constants/theme';
import { useAppState } from '@/hooks/use-app-state';

import { playSfx } from '@/audio/sound-manager';
import { FocusedBackgroundAudio } from '@/audio/focused-background-audio';

import {
  SACHEONSEONG_MOTIFS,
  createSacheonseongBoard,
  createSacheonseongDeal,
  findFirstSacheonseongHint,
  findSacheonseongPath,
  shuffleSacheonseongBoard,
  type SacheonseongCell,
} from './arcade-logic';
import { useArcade } from './arcade-store';
import { sacheonseongStars } from './round-stars';
import { PostcardResult } from './postcard-album';
import { RoundStarsView } from './round-stars-view';
import { ArcadeSaveNotice } from './arcade-save-notice';
import { ArcadeQuickSettings } from './arcade-quick-settings';
import { ArcadeResultSection } from './arcade-result-section';
import { CompanionCoach } from '@/rpg/companion-coach';
import { GAME_COACH } from '@/rpg/companion-lines';
import { useRpg } from '@/rpg/rpg-store';
import { getRpgStorage } from '@/rpg/rpg-db';
import { isTileRound, loadRoundState, MAX_SACHEONSEONG_STAGE } from './round-save';
import { RoundSaveNotice, useRoundSave } from './round-save-notice';
import { BOARD_BORDER_WIDTH, TILE_GAP, TILE_HEIGHT, TILE_PATH_GUTTER, sacheonseongBoardLayout, sacheonseongPathSegments, sacheonseongTileCenter } from './sacheonseong-layout';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { getStoryTrial, StoryTrialNotice } from './story-trial';
import { useWorldActive } from '@/world/use-world-active';
import { useScreenReaderEnabled } from './park-golf-controls';
import { BGM_CLUB_LOUNGE } from '@/audio/bgm';

const TILE_SET_IMAGE = require('../../assets/game/rpg/pixel/arcade/sacheonseong_tile_set.png');
const MAT_BOARD_TEXTURE = require('../../assets/game/rpg/pixel/arcade/board_sacheonseong.png');
const MAGNIFIER_ICON = require('../../assets/game/rpg/ui/ui_icon_magnifier_01.png');
const SHUFFLE_ICON = require('../../assets/game/rpg/ui/ui_icon_shuffle_pixel.png');
const SHUFFLE_GRID_SIZE = 16;
const ROUND_KEY = 'senior_club_tile_round_v1';
const TILE_HELP = '같은 문양의 패를 두 장 고르세요.';
const NO_PAIRS = '이어질 짝이 없어요. 패 다시 섞기를 눌러 주세요.';
const tileKey = (row: number, col: number) => `${row}-${col}`;
type FocusRequest = { key: string; column?: number; summary: string };
type FocusNode = React.ComponentRef<typeof View>;

const TILE_IMAGES: Record<string, NonNullable<ImageProps['source']>> = {
  crane: require('../../assets/game/rpg/pixel/tileset/tile_crane.png'),
  plum: require('../../assets/game/rpg/pixel/tileset/tile_plum.png'),
  maple: require('../../assets/game/rpg/pixel/tileset/tile_maple.png'),
  moon: require('../../assets/game/rpg/pixel/tileset/tile_moon.png'),
  celadon: require('../../assets/game/rpg/pixel/tileset/tile_celadon.png'),
  turtle: require('../../assets/game/rpg/pixel/tileset/tile_turtle.png'),
  peony: require('../../assets/game/rpg/pixel/tileset/tile_peony.png'),
  bamboo: require('../../assets/game/rpg/pixel/tileset/tile_bamboo.png'),
};

export function SacheonseongTileScreen({ storyChapter, onLeaveStory }: { storyChapter?: string; onLeaveStory?: () => void } = {}) {
  const { width, fontScale, scale } = useWindowDimensions();
  const { largeTextEnabled } = useAppState();
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReaderEnabled();
  const screenActive = useWorldActive();
  const screenScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const scrollHeight = useRef(0);
  const horizontalX = useRef(0);
  const targetNodes = useRef(new Map<string, FocusNode>());
  const pendingFocus = useRef<FocusRequest | null>(null);
  const resumeFocus = useRef<(() => void) | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [pairResult, setPairResult] = useState<{ message: string; source: 'hint' | 'play' } | null>(null);
  if (focusRequest && (!screenActive || !screenReader)) setFocusRequest(null);

  const cancelFocus = () => {
    pendingFocus.current = null;
    setFocusRequest(null);
  };
  const registerTarget = (key: string, node: FocusNode | null) => {
    if (node) targetNodes.current.set(key, node);
    else targetNodes.current.delete(key);
  };
  const stackControls = width < 360 || fontScale >= 1.3 || largeTextEnabled;
  const { recordSacheonseongClear, triggerHaptic, state, appearance } = useArcade();
  const { completeQuestStep, recordGameWithNpc, recordStoryResult } = useRpg();
  const [storage] = useState(getRpgStorage);
  const story = getStoryTrial(storyChapter, 'sacheonseong');
  const roundKey = story ? `${ROUND_KEY}_story_${story.id}` : ROUND_KEY;
  const [loadedRound] = useState(() => loadRoundState(storage, roundKey, isTileRound));
  const savedRound = loadedRound.value;
  const [stageNum, setStageNum] = useState(savedRound?.stageNum ?? 1);
  const [board, setBoard] = useState<SacheonseongCell[][]>(() => savedRound?.board ?? createSacheonseongBoard(4, 6));
  const boardViewportWidth = Math.min(width, Layout.maxContentWidth) - Layout.screenPadding * 2;
  const { tileWidth, scrollable } = sacheonseongBoardLayout(board[0].length, boardViewportWidth, largeTextEnabled || fontScale >= 1.3);
  const matchPending = useRef(false);
  React.useEffect(() => { matchPending.current = false; }, [board]);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
  const [hintPair, setHintPair] = useState<[{ row: number; col: number }, { row: number; col: number }] | null>(null);
  const boardScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeMatchPath, setActiveMatchPath] = useState<{ row: number; col: number }[] | null>(null);
  const [combo, setCombo] = useState(savedRound?.combo ?? 0);
  const [maxCombo, setMaxCombo] = useState(savedRound?.maxCombo ?? 0);
  const [completedHere, setCompletedHere] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    savedRound?.statusMessage ?? '같은 전통 문양 패 2장을 눌러 연결하세요 (2회 이하 꺾임 연결 가능).',
  );
  const [storyAttemptId, setStoryAttemptId] = useState(() => story ? savedRound?.storyAttemptId ?? randomUUID() : undefined);
  const roundSave = useRoundSave(storage, roundKey, loadedRound, { stageNum, board, combo, maxCombo, statusMessage, storyAttemptId });

  React.useEffect(() => {
    if (!activeMatchPath) return;
    const timer = setTimeout(() => setActiveMatchPath(null), 900);
    return () => clearTimeout(timer);
  }, [activeMatchPath]);

  const remainingCount = useMemo(
    () => board.reduce((sum, row) => sum + row.filter((c) => c.motifId !== null).length, 0),
    [board],
  );

  const noPairs = useMemo(() => remainingCount > 0 && !findFirstSacheonseongHint(board), [board, remainingCount]);
  const selectedMotifId = selectedCell ? board[selectedCell.row][selectedCell.col].motifId : null;
  const selectedMotif = SACHEONSEONG_MOTIFS.find((item) => item.id === selectedMotifId);
  const pairPrompt = selectedMotif ? `${selectedMotif.name} 선택 · 같은 패를 한 장 더 고르세요.` : TILE_HELP;
  const nearBoard = remainingCount === 0 ? '남은 패 0장' : pairResult?.message ?? (noPairs ? NO_PAIRS : pairPrompt);
  const canAdvance = !story && stageNum < MAX_SACHEONSEONG_STAGE;
  const nextStage = canAdvance ? stageNum + 1 : stageNum;
  const replayLabel = `제${stageNum}국 다시 하기`;
  const nextStageLabel = story ? '이야기 도전 다시 하기' : canAdvance ? `제${nextStage}국 시작하기` : replayLabel;
  const streakRecord = `최고 연속 맞추기 ${maxCombo}쌍`;
  const completionLabel = `${statusMessage} 별 ${sacheonseongStars(maxCombo)}개. ${streakRecord}.`;
  const showFallback = focusRequest?.key === 'result';
  const completed = remainingCount === 0;
  const fallbackLabel = completed
    ? `${completionLabel} ‘${nextStageLabel}’ 버튼을 선택해 주세요.`
    : focusRequest?.summary;

  React.useEffect(() => {
    if (!screenActive || !screenReader) {
      pendingFocus.current = null;
      return;
    }
    if (!focusRequest || pendingFocus.current !== focusRequest) return;
    let frame: number | undefined;
    let measuring = false;
    let active = true;
    const isCurrent = () => active && pendingFocus.current === focusRequest;
    const switchToResult = () => {
      if (!isCurrent() || focusRequest.key === 'result') return;
      const fallback = {
        key: 'result',
        summary: focusRequest.column === undefined ? focusRequest.summary : `${focusRequest.summary}. 다음 패를 선택해 주세요.`,
      };
      pendingFocus.current = fallback;
      setFocusRequest(fallback);
    };
    const schedule = () => {
      if (!isCurrent() || frame !== undefined || measuring) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!isCurrent()) return;
        const scroll = screenScroll.current;
        const inner = scroll?.getInnerViewRef();
        if (!scroll || !inner || scrollHeight.current <= 0) return;
        const node = targetNodes.current.get(focusRequest.key);
        if (!node) {
          switchToResult();
          return;
        }
        measuring = true;
        node.measureLayout(inner, (_x, y, _w, h) => {
          measuring = false;
          if (!isCurrent()) return;
          if (targetNodes.current.get(focusRequest.key) !== node || screenScroll.current !== scroll) {
            schedule();
            return;
          }
          if (h <= 0) {
            switchToResult();
            return;
          }
          const col = focusRequest.column;
          if (col !== undefined && scrollable) {
            const tileX = BOARD_BORDER_WIDTH + TILE_PATH_GUTTER + col * (tileWidth + TILE_GAP);
            if (tileX < horizontalX.current || tileX + tileWidth > horizontalX.current + boardViewportWidth) {
              boardScroll.current?.scrollTo({ x: Math.max(0, tileX - tileWidth), animated: false });
            }
          }
          if (y < scrollY.current || y + h > scrollY.current + scrollHeight.current) {
            scroll.scrollTo({ y: Math.max(0, y - 12), animated: false });
          }
          frame = requestAnimationFrame(() => {
            frame = undefined;
            if (!isCurrent()) return;
            if (targetNodes.current.get(focusRequest.key) !== node || screenScroll.current !== scroll) {
              schedule();
              return;
            }
            pendingFocus.current = null;
            AccessibilityInfo.sendAccessibilityEvent?.(node, 'focus');
          });
        }, () => {
          measuring = false;
          switchToResult();
        });
      });
    };
    resumeFocus.current = schedule;
    schedule();
    return () => {
      active = false;
      resumeFocus.current = null;
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [focusRequest, screenReader, screenActive, boardViewportWidth, scrollable, tileWidth]);

  const startNewStage = (stage: number) => {
    cancelFocus();
    setPairResult(null);
    triggerHaptic('light');
    setStageNum(stage);
    setBoard(stage > 1 ? createSacheonseongDeal(stage).board : createSacheonseongBoard(4, 6));
    setSelectedCell(null);
    setHintPair(null);
    setActiveMatchPath(null);
    setCombo(0);
    setMaxCombo(0);
    setCompletedHere(false);
    if (story) setStoryAttemptId(randomUUID());
    setStatusMessage(`제${stage}국 전통 패 사천성 대국이 시작되었습니다!`);
  };

  const continueFromResult = (stage: number) => {
    startNewStage(stage);
    if (screenReader === false) screenScroll.current?.scrollTo({ y: 0, animated: false });
  };

  const shuffleRemainingTiles = () => {
    cancelFocus();
    triggerHaptic('medium');
    const nextBoard = shuffleSacheonseongBoard(board);
    setBoard(nextBoard);
    setSelectedCell(null);
    setHintPair(null);
    setActiveMatchPath(null);
    const message = findFirstSacheonseongHint(nextBoard)
      ? '남은 패를 다시 섞었어요. 돋보기로 다음 짝을 찾아보세요.'
      : NO_PAIRS;
    setStatusMessage(message);
    setPairResult({ message, source: 'play' });
  };

  const handleShowHint = () => {
    cancelFocus();
    triggerHaptic('light');
    const found = findFirstSacheonseongHint(board);
    setSelectedCell(null);
    setActiveMatchPath(null);
    setHintPair(found);
    let message = NO_PAIRS;
    if (found) {
      const motif = SACHEONSEONG_MOTIFS.find((m) => m.id === board[found[0].row][found[0].col].motifId);
      if (scrollable) {
        const firstCol = Math.min(found[0].col, found[1].col);
        const firstTileX = BOARD_BORDER_WIDTH + TILE_PATH_GUTTER + firstCol * (tileWidth + TILE_GAP);
        boardScroll.current?.scrollTo({ x: Math.max(0, firstTileX - tileWidth), animated: reduceMotion === false });
      }
      message = `돋보기 힌트: ${motif?.name ?? '동일'} 패 ${found[0].row + 1}행 ${found[0].col + 1}열과 ${found[1].row + 1}행 ${found[1].col + 1}열을 찾아보세요.`;
    }
    setStatusMessage(message);
    setPairResult({ message, source: 'hint' });
    // Identical results still need to be spoken on every explicit request.
    if (screenReader) AccessibilityInfo.announceForAccessibility(message);
  };

  const handleTilePress = (row: number, col: number) => {
    if (matchPending.current) return;
    const target = board[row]?.[col];
    if (!target?.motifId) return;
    cancelFocus();
    setPairResult(null);

    if (!selectedCell) {
      triggerHaptic('light');
      setSelectedCell({ row, col });
      if (hintPair && !hintPair.some((cell) => cell.row === row && cell.col === col)) setHintPair(null);
      setStatusMessage(`${SACHEONSEONG_MOTIFS.find((motif) => motif.id === target.motifId)?.name ?? '패'} 선택. 같은 패를 하나 더 누르세요. 다시 누르면 선택이 취소됩니다.`);
      return;
    }

    if (selectedCell.row === row && selectedCell.col === col) {
      setSelectedCell(null);
      setStatusMessage('선택을 취소했습니다. 같은 패 두 장을 눌러 주세요.');
      return;
    }

    const path = findSacheonseongPath(board, selectedCell, { row, col });
    if (!path) {
      triggerHaptic('light');
      setSelectedCell({ row, col });
      setHintPair(null);
      setCombo(0);
      const sameMotif = board[selectedCell.row]?.[selectedCell.col]?.motifId === target.motifId;
      const message = sameMotif
        ? '같은 문양이지만 길이 막혀 있어요. 다른 짝을 찾거나 돋보기 힌트를 눌러 보세요.'
        : '문양이 달라요. 방금 고른 패와 같은 문양을 찾아보세요.';
      setStatusMessage(message);
      setPairResult({ message, source: 'play' });
      return;
    }

    // Valid match!
    matchPending.current = true;
    triggerHaptic('medium');
    playSfx('tileMatch', state.soundEnabled);
    setActiveMatchPath(path);
    const nextBoard = board.map((r) =>
      r.map((c) => {
        if ((c.row === selectedCell.row && c.col === selectedCell.col) || (c.row === row && c.col === col)) {
          return { ...c, motifId: null };
        }
        return c;
      }),
    );
    const nextCombo = combo + 1;
    const nextMaxCombo = Math.max(maxCombo, nextCombo);
    setBoard(nextBoard);
    setSelectedCell(null);
    setHintPair(null);
    setCombo(nextCombo);
    setMaxCombo(nextMaxCombo);
    if (nextCombo >= 3) playSfx('combo', state.soundEnabled);

    const surviving = nextBoard.flat().filter((cell) => cell.motifId !== null);
    const leftAfter = surviving.length;
    const nextPair = leftAfter > 0 && findFirstSacheonseongHint(nextBoard);
    const summary = `짝을 맞췄어요 · ${nextCombo}번 연속\n남은 패 ${leftAfter}장`;
    let focus: FocusRequest;
    if (leftAfter === 0) {
      setCompletedHere(true);
      focus = { key: 'complete', summary: '마지막 짝을 맞췄어요.' };
      playSfx('chime', state.soundEnabled);
      const storyRecorded = story && storyAttemptId ? recordStoryResult({ type: 'sacheonseong', maxCombo: nextMaxCombo, chapterId: story.id, attemptId: storyAttemptId }) : false;
      const storyNote = story ? (!storyRecorded ? ' 이야기 기록이 반영되지 않았어요. 마을에서 진행 상태를 확인해 주세요.' : nextMaxCombo >= 3 ? ' 이야기 목표를 마쳤습니다.' : ' 이야기 목표인 3연속에 이르지 못해 다시 도전할 수 있습니다.') : '';
      setStatusMessage(`제${stageNum}국 모든 전통 패 제거 완료! (+${170 + nextMaxCombo * 10} CP · 인장 +1)${storyNote}`);
      recordSacheonseongClear(nextMaxCombo);
      completeQuestStep('sacheonseong');
      recordGameWithNpc(GAME_COACH.sacheonseong);
    } else if (!nextPair) {
      const message = `${summary} · ${NO_PAIRS}`;
      setStatusMessage(message);
      setPairResult({ message: `짝을 맞췄어요 · 남은 패 ${leftAfter}장\n${NO_PAIRS}`, source: 'play' });
      focus = { key: 'shuffle', summary: message };
    } else {
      const next = surviving.find((cell) => cell.row > row || (cell.row === row && cell.col > col)) ?? surviving[0];
      setStatusMessage(summary);
      setPairResult({ message: summary, source: 'play' });
      focus = { key: tileKey(next.row, next.col), column: next.col, summary };
    }
    if (screenReader && screenActive) {
      pendingFocus.current = focus;
      setFocusRequest(focus);
    }
  };

  const visiblePath = activeMatchPath ?? (hintPair ? findSacheonseongPath(board, hintPair[0], hintPair[1]) : null);
  // 20dp에 가장 가까운 정수 배율로 그려 물리 픽셀 경계에 맞춥니다.
  const shuffleIconSize = SHUFFLE_GRID_SIZE * Math.max(1, Math.round(20 * scale / SHUFFLE_GRID_SIZE)) / scale;
  const shuffleIcon = (
    <Image
      source={SHUFFLE_ICON}
      style={{ width: shuffleIconSize, height: shuffleIconSize, flexShrink: 0 }}
      contentFit="contain"
      allowDownscaling={false}
      // Android drawable 번호를 그대로 쓰므로 이전 APK의 디스크 이미지를 피합니다.
      cachePolicy="memory"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );

  return (
    <Screen testID="sacheonseong-screen" contentContainerStyle={styles.container} scrollRef={screenScroll}
      scrollViewProps={{
        onLayout: (event) => {
          scrollHeight.current = event.nativeEvent.layout.height;
          resumeFocus.current?.();
        },
        onContentSizeChange: () => resumeFocus.current?.(),
        onScroll: (event) => { scrollY.current = event.nativeEvent.contentOffset.y; },
        scrollEventThrottle: 16,
      }}>
      <FocusedBackgroundAudio source={BGM_CLUB_LOUNGE} enabled={state.soundEnabled} />
      <ArcadeSaveNotice />
      <ArcadeQuickSettings />
      {/* 1. 상단 스테이지 & 남은 패 & 콤보 HUD */}
      <View style={styles.hudCard}>
        <View style={[styles.hudTopRow, stackControls && styles.stackedHud]}>
          <View>
            <AppText variant="caption" style={{ color: '#D8B384' }}>
              전통 길상 문양 사천성
            </AppText>
            <AppText variant="sectionTitle" style={{ color: '#FCF9F2' }}>
              제{stageNum}국 · 매화 다실
            </AppText>
          </View>
          <View style={styles.comboBadge}>
            <AppText variant="bodyStrong" style={{ color: '#182620' }}>
              {combo > 0 ? `${combo}연속 성공!` : '연타 대기'}
            </AppText>
          </View>
        </View>
        <View style={[styles.hudBottomRow, stackControls && styles.stackedHud]}>
          <AppText variant="title" style={styles.remainingText}>
            남은 패 {remainingCount}장
          </AppText>
          <AppText variant="caption" style={{ color: '#E4EDDA' }}>
            최고 {maxCombo}연타 · 문양+한자 이중 표기
          </AppText>
        </View>
        <AppText variant="caption" style={{ color: '#E4EDDA' }}>
          {stageNum === 1 ? '입문 배치 · 나란히 놓인 같은 패부터 찾아보세요.' : '섞인 배치 · 바깥줄의 같은 패부터 찾아보세요.'} 시간 제한은 없어요.
        </AppText>
      </View>
      {!completed ? <RoundSaveNotice status={roundSave.status} onRetry={roundSave.retry} /> : null}
      {story && storyAttemptId ? <StoryTrialNotice chapter={story} onLeave={onLeaveStory && (() => {
        cancelFocus();
        onLeaveStory();
      })} canAbandon={!completed} onAbandon={() => {
        recordStoryResult({ type: 'sacheonseong', outcome: 'failure', chapterId: story.id, attemptId: storyAttemptId });
        startNewStage(stageNum);
      }} /> : null}

      {/* 함께 한 판 — 이 다도명인 코치 패널 */}
      <CompanionCoach
        npcId={GAME_COACH.sacheonseong}
        mood={remainingCount === 0 ? 'success' : 'start'}
      />

      {/* 2. 솔잎색 다포(茶布) 매트 보드 & 고대비 원목·상아 타일 그리드 */}
      <AppText variant="caption" style={styles.boardGuide}
        accessibilityElementsHidden={completed} importantForAccessibility={completed ? 'no' : 'auto'}>
        같은 문양 두 장을 최대 두 번 꺾어 이으세요. 빈 칸과 패판 바깥을 지날 수 있어요.
        {scrollable ? ' 패판은 옆으로 밀어 볼 수 있습니다.' : ''}
      </AppText>
      {!completed ? (
        <View style={[styles.toolRow, stackControls && styles.stackedRow]}>
          <View style={stackControls ? styles.stackedControl : { flex: 1 }}>
            <SeniorButton testID="btn-sacheonseong-hint" label="돋보기 힌트" variant="accent"
              leftAccessory={<Image source={MAGNIFIER_ICON} style={styles.toolIcon} contentFit="contain" accessible={false} />}
              accessibilityHint="이어질 수 있는 패 두 장을 표시합니다." onPress={handleShowHint} />
          </View>
          <View style={stackControls ? styles.stackedControl : { flex: 1 }}>
            <SeniorButton testID="btn-sacheonseong-shuffle" label="패 다시 섞기"
              ref={(node) => registerTarget('shuffle', node)}
              accessibilityLabel={focusRequest?.key === 'shuffle' ? `패 다시 섞기. ${focusRequest.summary}` : '패 다시 섞기'}
              leftAccessory={shuffleIcon} variant={noPairs ? 'accent' : 'secondary'} onPress={shuffleRemainingTiles} />
          </View>
        </View>
      ) : null}
      <View ref={(node) => registerTarget('result', node)} collapsable={false}
        onLayout={() => resumeFocus.current?.()}
        accessible={showFallback} accessibilityLabel={showFallback ? fallbackLabel : undefined}
        accessibilityElementsHidden={completed && !showFallback}
        importantForAccessibility={completed && !showFallback ? 'no-hide-descendants' : 'auto'}
        style={[styles.pairStatus, { minHeight: 20 + 3 * Math.ceil((largeTextEnabled ? LineHeights.large.caption : LineHeights.standard.caption) * fontScale) }]}>
        <AppText variant="caption" style={styles.pairStatusText} selectable={false}
          testID="sacheonseong-pair-result" accessibilityLiveRegion={completed || focusRequest || pairResult?.source === 'hint' ? 'none' : 'polite'}
          importantForAccessibility={focusRequest ? 'no' : 'yes'}>{nearBoard}</AppText>
      </View>
      <ScrollView ref={boardScroll} horizontal scrollEventThrottle={16} scrollEnabled={scrollable}
        accessibilityElementsHidden={completed} importantForAccessibility={completed ? 'no-hide-descendants' : 'auto'}
        onScroll={(event) => { horizontalX.current = event.nativeEvent.contentOffset.x; }}
        showsHorizontalScrollIndicator={scrollable} accessibilityLabel={scrollable ? '사천성 패판, 좌우로 스크롤 가능' : '사천성 패판'}>
      <View style={styles.matBoard}>
        <Image
          source={MAT_BOARD_TEXTURE}
          style={styles.matBoardTexture}
          contentFit="fill"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <View style={styles.tileGrid}>
        {board.map((row, rIdx) => (
          <View key={`row-${rIdx}`} style={styles.gridRow}>
            {row.map((cell) => {
              if (!cell.motifId) {
                return <View key={`empty-${cell.row}-${cell.col}`} style={[styles.emptySlot, { width: tileWidth }]} />;
              }
              const motif =
                SACHEONSEONG_MOTIFS.find((m) => m.id === cell.motifId) ?? SACHEONSEONG_MOTIFS[0];
              const isSelected =
                selectedCell?.row === cell.row && selectedCell?.col === cell.col;
              const isHinted =
                (hintPair?.[0].row === cell.row && hintPair?.[0].col === cell.col) ||
                (hintPair?.[1].row === cell.row && hintPair?.[1].col === cell.col);
              const tileImg = TILE_IMAGES[cell.motifId];
              const key = tileKey(cell.row, cell.col);

              return (
                <Pressable
                  key={`tile-${key}`}
                  ref={(node) => registerTarget(key, node)}
                  testID={`sacheonseong-tile-${cell.row}-${cell.col}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${motif.name} 패 (${motif.hanja}), ${cell.row + 1}행 ${cell.col + 1}열${isHinted ? ', 힌트' : ''}${focusRequest?.key === key ? `. ${focusRequest.summary}` : ''}`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => handleTilePress(cell.row, cell.col)}
                  style={({ pressed }) => [
                    styles.tileOuter, { width: tileWidth },
                    appearance.tile === 'plum' && styles.plumTile,
                    isHinted && styles.tileHinted,
                    isSelected && styles.tileSelected,
                    pressed && styles.tilePressed,
                  ]}>
                  <View style={styles.tileImageWrapper}>
                    {tileImg ? (
                      <Image source={tileImg} style={styles.tileImage} contentFit="cover" />
                    ) : (
                      <View style={styles.tileTopFace}>
                        <AppText style={styles.symbolText}>{motif.symbol}</AppText>
                      </View>
                    )}
                    {appearance.tile === 'plum' ? <Image source={require('../../assets/game/rpg/pixel/postcards/plum-small.png')} accessible={false} style={styles.plumTileMark} pointerEvents="none" /> : null}
                    <View style={[styles.hanjaCorner, { backgroundColor: 'rgba(255,255,255,0.92)' }]}>
                      <AppText
                        variant="caption"
                        style={[styles.hanjaText, { color: motif.accentColor }]}>
                        {motif.hanja}
                      </AppText>
                    </View>
                    {isSelected || isHinted ? (
                      <View style={[styles.tileStatusBadge, isSelected && styles.selectedBadge]} pointerEvents="none">
                        <AppText style={styles.tileStatusText}>{isSelected ? '선택' : '힌트'}</AppText>
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
        {visiblePath ? (
          <View style={styles.matchPathOverlay} pointerEvents="none" testID="sacheonseong-match-path"
            accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {sacheonseongPathSegments(visiblePath, board.length, board[0].length, tileWidth).map((segment, index) => (
              <View key={`segment-${index}`} testID={`sacheonseong-path-segment-${index}`}
                style={[styles.matchPathSegment, segment, !activeMatchPath && styles.hintPathSegment]} />
            ))}
            {activeMatchPath && [activeMatchPath[0], activeMatchPath[activeMatchPath.length - 1]].map((cell) => (
              <View key={tileKey(cell.row, cell.col)} testID={`sacheonseong-match-end-${tileKey(cell.row, cell.col)}`}
                style={[styles.matchPathEnd, sacheonseongTileCenter(cell, tileWidth)]} />
            ))}
          </View>
        ) : null}
        </View>
      </View>
      </ScrollView>

      {completed ? (
        <ArcadeResultSection scrollRef={screenScroll}
          reveal={screenActive && completedHere && screenReader === false && (reduceMotion !== false || activeMatchPath === null)}
          animated={reduceMotion === false}>
          <Card style={styles.controlCard}>
            <View ref={(node) => registerTarget('complete', node)} collapsable={false} accessible={!showFallback}
              accessibilityElementsHidden={showFallback}
              importantForAccessibility={showFallback ? 'no-hide-descendants' : 'auto'}
              accessibilityLabel={completionLabel}>
              <View importantForAccessibility="no-hide-descendants">
                <RoundStarsView stars={sacheonseongStars(maxCombo)} title={`제${stageNum}국 완료!`}
                  detail={streakRecord} celebrate={completedHere} />
                <AppText variant="bodyStrong" style={styles.pairStatusText}>{statusMessage}</AppText>
              </View>
            </View>
            <RoundSaveNotice status={roundSave.status} onRetry={roundSave.retry} />
            <PostcardResult sport="sacheonseongClears" celebrate={completedHere && screenActive} />
            <View style={styles.stageClearCelebration}>
              {completedHere ? <View style={styles.stageClearVfx}>
                <PixelFx name="promotion" scale={0.42} />
              </View> : null}
              <SeniorButton testID="btn-sacheonseong-next" label={nextStageLabel} variant="accent"
                onPress={() => continueFromResult(nextStage)} />
            </View>
            {canAdvance ? <SeniorButton testID="btn-sacheonseong-replay-stage" label={replayLabel}
              variant="secondary" onPress={() => continueFromResult(stageNum)} /> : null}
          </Card>
        </ArcadeResultSection>
      ) : null}

      {/* 4. 전통 길상 문양 원목·상아 패 도감 프리뷰 (ASSET-019) */}
      <Card style={styles.tileGuideCard}>
        <AppText variant="bodyStrong" style={{ color: '#182620' }}>
          전통 길상 문양 원목·상아 패 도감
        </AppText>
        <Image source={TILE_SET_IMAGE} style={styles.tileGuideImage} contentFit="contain" />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Layout.screenPadding,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxxl,
    gap: Spacing.md,
  },
  hudCard: {
    backgroundColor: '#0E5142',
    borderRadius: PixelRadius,
    borderWidth: 2,
    borderColor: '#D8B384',
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  hudTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stackedHud: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.sm },
  stackedRow: { flexDirection: 'column' },
  stackedControl: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch' },
  comboBadge: {
    backgroundColor: '#F0BF4F',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  hudBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 4,
  },
  remainingText: {
    color: '#F0BF4F',
    fontVariant: ['tabular-nums'],
  },
  matBoard: {
    backgroundColor: PixelPalette.pineDark,
    borderRadius: PixelRadius,
    borderWidth: BOARD_BORDER_WIDTH,
    borderColor: PixelPalette.outline,
    position: 'relative',
  },
  boardGuide: { color: '#315B38' },
  tileGrid: { padding: TILE_PATH_GUTTER, gap: TILE_GAP, position: 'relative' },
  matBoardTexture: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: PixelRadius,
    zIndex: 0,
  },
  gridRow: {
    flexDirection: 'row',
    gap: TILE_GAP,
    zIndex: 1,
  },
  emptySlot: {
    height: TILE_HEIGHT,
    borderRadius: PixelRadius,
    backgroundColor: 'rgba(24, 38, 32, 0.25)',
  },
  tileOuter: {
    height: TILE_HEIGHT,
    borderRadius: PixelRadius,
    backgroundColor: '#D8B384',
    borderWidth: 2,
    borderColor: '#6E4228',
    overflow: 'hidden',
  },
  tileSelected: {
    borderColor: '#F0BF4F',
    borderWidth: 3,
  },
  tilePressed: { opacity: 0.76 },
  plumTile: {
    borderColor: '#9B3450',
    borderWidth: 3,
  },
  plumTileMark: {
    position: 'absolute', right: 0, bottom: 0, width: 8, height: 8,
  },
  tileHinted: {
    borderColor: '#C2410C',
    borderWidth: 3.5,
  },
  tileImageWrapper: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  tileTopFace: {
    flex: 1,
    backgroundColor: '#FCF9F2',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingTop: 10,
  },
  hanjaCorner: {
    position: 'absolute',
    top: 3,
    left: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#D8B384',
  },
  hanjaText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontWeights.strong,
  },
  tileStatusBadge: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: 2, backgroundColor: '#9A3412' },
  selectedBadge: { backgroundColor: '#0E5142' },
  tileStatusText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontFamily: FontWeights.strong },
  symbolText: {
    fontSize: 22,
    lineHeight: 26,
  },
  matchPathOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
  },
  matchPathSegment: { position: 'absolute', backgroundColor: '#FFE282', borderWidth: 1, borderColor: PixelPalette.outline, borderRadius: 3 },
  hintPathSegment: { backgroundColor: PixelPalette.hanji, opacity: 0.84 },
  matchPathEnd: {
    position: 'absolute', width: 14, height: 14, marginLeft: -7, marginTop: -7,
    borderWidth: 2, borderColor: PixelPalette.outline, backgroundColor: '#FFE282', transform: [{ rotate: '45deg' }],
  },
  motifNameText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontWeights.emphasis,
  },
  controlCard: {
    backgroundColor: '#FCF9F2',
    borderColor: '#6E4228',
    borderWidth: 2,
    gap: Spacing.sm,
  },
  toolRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  pairStatus: { justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#F7EFDC', borderWidth: 2, borderColor: '#A87B4F' },
  pairStatusText: { color: '#182620' },
  toolIcon: {
    width: 20,
    height: 20,
    flexShrink: 0,
  },
  stageClearCelebration: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  stageClearVfx: {
    width: 84,
    height: 59,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  tileGuideCard: {
    backgroundColor: '#FCF9F2',
    borderColor: '#D8B384',
    borderWidth: 1.5,
    gap: Spacing.xs,
  },
  tileGuideImage: {
    width: '100%',
    height: 132,
  },
});
