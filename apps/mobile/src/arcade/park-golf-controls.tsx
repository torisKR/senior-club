import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import { PixelRadius } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { FontWeights, Spacing } from '@/constants/theme';

import type { ParkGolfMode } from './park-golf-board';
import { PARK_GOLF_BUTTON_ANGLES, type ParkGolfAim } from './park-golf-physics';
import { ArcadeInputSaveNotice } from './arcade-save-notice';

const POWER_PRESETS: readonly { step: 1 | 2 | 3; label: string }[] = [
  { step: 1, label: '1단 (톡 치기)' },
  { step: 2, label: '2단 (표준)' },
  { step: 3, label: '3단 (강타)' },
];
const angleText = (deg: number, unit: string) =>
  deg < 0 ? `왼쪽 ${Math.abs(deg)}${unit}` : deg > 0 ? `오른쪽 ${deg}${unit}` : `홀컵 정면 0${unit}`;

/** 화면 낭독기(TalkBack)가 켜져 있으면 끌기 대신 버튼 방식을 기본으로 씁니다. 확인 전에는 null. */
export function useScreenReaderEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', (next) => { if (active) setEnabled(next); });
    AccessibilityInfo.isScreenReaderEnabled().then(
      (next) => { if (active) setEnabled((old) => old ?? next); },
      () => undefined,
    );
    return () => { active = false; subscription?.remove(); };
  }, []);
  return enabled;
}

export interface ParkGolfControlsProps {
  aimAngle: number;
  powerStep: 1 | 2 | 3;
  aims: Readonly<Record<1 | 2 | 3, ParkGolfAim>>;
  onAim: (deg: number) => void;
  onPower: (step: 1 | 2 | 3) => void;
  stack: boolean;
  busy: boolean;
  shootLabel: string;
  onShoot: () => void;
}

export function ParkGolfModeControl({ mode, inputSaveFailed, busy, onModeChange }: {
  mode: ParkGolfMode;
  inputSaveFailed: boolean;
  busy: boolean;
  onModeChange: (mode: ParkGolfMode) => void;
}) {
  const dragging = mode === 'drag';
  return (
    <>
      <AppText variant="body" style={styles.help}>
        {dragging
          ? '공 주변 점선 원을 뒤로 당겼다 놓으세요. 당긴 반대쪽으로 굴러가고, 공 쪽으로 되돌려 놓으면 취소됩니다.'
          : '경기판 아래에서 방향과 힘을 고르세요. 점선으로 경로를 확인한 뒤 샷 버튼을 누르면 됩니다.'}
      </AppText>
      <SeniorButton testID="btn-parkgolf-mode" label={dragging ? '버튼으로 치기' : '끌어서 치기로 바꾸기'}
        variant="secondary" disabled={busy} onPress={() => onModeChange(dragging ? 'button' : 'drag')} />
      {inputSaveFailed ? <ArcadeInputSaveNotice /> : null}
    </>
  );
}

export function ParkGolfControls({ aimAngle, powerStep, aims, onAim, onPower, stack, busy, shootLabel, onShoot }: ParkGolfControlsProps) {
  return (
    <>
      <AppText variant="caption" style={styles.controlLabel}>1. 방향 조준 (현재 {angleText(aimAngle, '°')})</AppText>
      <View style={styles.presetRow}>
        {PARK_GOLF_BUTTON_ANGLES.map((deg) => {
          const selected = aimAngle === deg;
          return (
            <Pressable
              key={deg}
              accessibilityRole="button"
              accessibilityLabel={angleText(deg, '도')}
              accessibilityState={{ selected, disabled: busy }}
              disabled={busy}
              onPress={() => onAim(deg)}
              style={[styles.angleBtn, stack && styles.wideAngleBtn, selected && styles.angleBtnSelected]}>
              <AppText variant="caption" style={{ color: selected ? '#FCF9F2' : '#182620', fontFamily: FontWeights.emphasis }}>
                {deg < 0 ? `좌 ${Math.abs(deg)}°` : deg > 0 ? `우 ${deg}°` : '정면 0°'}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <AppText variant="caption" style={styles.controlLabel}>2. 힘마다 예상 결과를 보고 고르세요</AppText>
      <View style={[styles.powerRow, stack && styles.stackedRow]}>
        {POWER_PRESETS.map((item) => {
          const selected = powerStep === item.step;
          const { result } = aims[item.step];
          const estimate = result.holed ? '예상 홀인' : `예상 ${result.distanceToCup}m 남음`;
          return (
            <Pressable
              key={item.step}
              testID={`parkgolf-power-${item.step}`}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}, ${estimate}`}
              accessibilityState={{ selected, disabled: busy }}
              disabled={busy}
              onPress={() => onPower(item.step)}
              style={[styles.powerBtn, stack && styles.stackedControl, selected && styles.powerBtnSelected]}>
              <AppText variant="bodyStrong" style={{ color: selected ? '#FFFFFF' : '#182620', textAlign: 'center' }}>{item.label}</AppText>
              <AppText variant="caption" style={{ color: selected ? '#FFFFFF' : '#526451', textAlign: 'center' }}>{estimate}</AppText>
            </Pressable>
          );
        })}
      </View>

      <SeniorButton testID="btn-parkgolf-shoot" label={shootLabel} variant="accent" disabled={busy} onPress={onShoot} />
    </>
  );
}

const styles = StyleSheet.create({
  help: { color: '#182620' },
  controlLabel: { color: '#6E4228', fontFamily: FontWeights.emphasis, marginTop: 4 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stackedRow: { flexDirection: 'column', alignItems: 'stretch' },
  stackedControl: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch' },
  angleBtn: {
    flex: 1, minWidth: 48, minHeight: 56, borderRadius: PixelRadius, borderWidth: 1.5,
    borderColor: '#6E4228', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  angleBtnSelected: { backgroundColor: '#0E5142', borderColor: '#0E5142' },
  wideAngleBtn: { flexBasis: '45%', paddingVertical: 6 },
  powerRow: { flexDirection: 'row', gap: Spacing.xs, marginBottom: 4 },
  powerBtn: {
    flex: 1, minWidth: 48, minHeight: 56, borderRadius: PixelRadius, borderWidth: 2, borderColor: '#D8B384',
    backgroundColor: '#FFFFFF', paddingVertical: 6, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center',
  },
  powerBtnSelected: { backgroundColor: '#C2410C', borderColor: '#9A3412' },
});
