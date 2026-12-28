import React, { useCallback, useEffect, useMemo } from 'react';
import { AppState, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { joystickVector, STOPPED_JOYSTICK } from './joystick-direction';

type StepDirection = 'up' | 'down' | 'left' | 'right';

const BASE_SIZE = 136;
const THUMB_SIZE = 60;
const MAX_TRAVEL = (BASE_SIZE - THUMB_SIZE) / 2;

const DELTAS: Record<StepDirection, { dx: number; dy: number; label: string }> = {
  up: { dx: 0, dy: -1, label: '위로 걷기' },
  down: { dx: 0, dy: 1, label: '아래로 걷기' },
  left: { dx: -1, dy: 0, label: '왼쪽으로 걷기' },
  right: { dx: 1, dy: 0, label: '오른쪽으로 걷기' },
};

/**
 * 떠다니는 가상 조이스틱. 마을의 빈 곳 어디든 누르면 그 자리에 조이스틱이 생기고,
 * 끄는 방향과 세기(0~1)를 그대로 넘겨 8방향으로 걷습니다. 손을 떼면 좌하단 쉼 자리로 돌아갑니다.
 * 화면 위 버튼·대화창은 이 층보다 위에 있어 그대로 눌립니다. onStep 은 TalkBack 한 칸 걷기입니다.
 */
export function VirtualJoystick({
  vector,
  onStep,
  disabled = false,
  reduceMotion = null,
  restLeft = 16,
  restBottom = 16,
}: {
  vector: SharedValue<{ x: number; y: number }>;
  onStep: (dx: number, dy: number) => void;
  disabled?: boolean;
  reduceMotion?: boolean | null;
  /** 손을 떼고 있을 때 조이스틱이 쉬는 좌하단 위치(dp). */
  restLeft?: number;
  restBottom?: number;
}) {
  const thumbX = useSharedValue(0);
  const thumbY = useSharedValue(0);
  const areaHeight = useSharedValue(0);
  const touchOrigin = useSharedValue<{ x: number; y: number } | null>(null);
  const enabled = useSharedValue(!disabled);

  const stopGesture = useCallback((animate: boolean) => {
    'worklet';
    touchOrigin.set(null);
    vector.set(STOPPED_JOYSTICK);
    thumbX.set(animate ? withSpring(0) : 0);
    thumbY.set(animate ? withSpring(0) : 0);
  }, [touchOrigin, vector, thumbX, thumbY]);

  useEffect(() => {
    const syncInput = (status: string | null) => {
      scheduleOnUI((canUse: boolean) => {
        'worklet';
        enabled.set(canUse);
        if (!canUse) stopGesture(false);
      }, !disabled && (status === null || status === 'active'));
    };
    syncInput(AppState.currentState ?? null);
    const subscription = AppState.addEventListener('change', syncInput);
    return () => {
      subscription.remove();
      syncInput('inactive');
    };
  }, [disabled, enabled, stopGesture]);

  const gesture = useMemo(() => Gesture.Pan()
    .enabled(!disabled)
    .maxPointers(1)
    .minDistance(0)
    .shouldCancelWhenOutside(false)
    .onBegin(({ x, y }) => {
      'worklet';
      if (!enabled.get()) return;
      thumbX.set(0);
      thumbY.set(0);
      touchOrigin.set({ x, y });
    })
    .onUpdate(({ x, y, numberOfPointers }) => {
      'worklet';
      const origin = touchOrigin.get();
      if (!enabled.get() || !origin) return;
      if (numberOfPointers !== 1) {
        stopGesture(false);
        return;
      }
      const dx = x - origin.x;
      const dy = y - origin.y;
      const length = Math.hypot(dx, dy);
      const scale = length > MAX_TRAVEL ? MAX_TRAVEL / length : 1;
      thumbX.set(dx * scale);
      thumbY.set(dy * scale);
      vector.set(joystickVector(dx, dy, MAX_TRAVEL));
    })
    .onFinalize((_event, success) => {
      'worklet';
      if (touchOrigin.get()) stopGesture(success && reduceMotion === false);
    }), [disabled, enabled, reduceMotion, stopGesture, thumbX, thumbY, touchOrigin, vector]);

  const baseStyle = useAnimatedStyle(() => {
    const origin = touchOrigin.get();
    const height = areaHeight.get();
    return {
      opacity: height === 0 ? 0 : origin ? 1 : 0.55,
      transform: [
        { translateX: origin ? origin.x - BASE_SIZE / 2 : restLeft },
        { translateY: origin ? origin.y - BASE_SIZE / 2 : height - restBottom - BASE_SIZE },
      ],
    };
  });
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.get() }, { translateY: thumbY.get() }],
  }));

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (disabled) return;
    const delta = DELTAS[event.nativeEvent.actionName as StepDirection];
    if (delta) onStep(delta.dx, delta.dy);
  };

  return (
    <GestureDetector gesture={gesture} touchAction="none">
      <View collapsable={false} testID="joystick-area" style={StyleSheet.absoluteFill}
        onLayout={({ nativeEvent }) => areaHeight.set(nativeEvent.layout.height)}>
        <Animated.View
          testID="virtual-joystick"
          pointerEvents="box-none"
          style={[styles.base, baseStyle]}
          accessible
          accessibilityRole="adjustable"
          accessibilityState={{ disabled }}
          accessibilityLabel="이동 조이스틱"
          accessibilityHint="마을 어디든 손을 대고 원하는 방향으로 끌면 걷습니다. 화면 읽기 도구의 동작 메뉴에서 방향을 선택하면 한 칸 이동합니다."
          accessibilityActions={(Object.keys(DELTAS) as StepDirection[]).map((name) => ({ name, label: DELTAS[name].label }))}
          onAccessibilityAction={onAccessibilityAction}>
          <Animated.View pointerEvents="none" style={[styles.thumb, thumbStyle]} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  base: {
    position: 'absolute', left: 0, top: 0,
    width: BASE_SIZE,
    height: BASE_SIZE,
    borderRadius: BASE_SIZE / 2,
    backgroundColor: 'rgba(24, 38, 32, 0.45)',
    borderWidth: 3,
    borderColor: 'rgba(252, 249, 242, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: '#FCF9F2',
    borderWidth: 3,
    borderColor: '#8A5A2B',
  },
});
