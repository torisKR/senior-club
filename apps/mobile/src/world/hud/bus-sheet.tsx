import React from 'react';
import { Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PixelPalette, PixelRadius } from '@/components/game/pixel-theme';
import { AppText, SeniorButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useEffectiveSafeAreaInsets } from '@/hooks/use-effective-safe-area-insets';

import { busDestinations } from '../maps';
import type { MapId } from '../maps/map-types';

/** 버스 정류장에서 행선지를 고릅니다. */
export function BusSheet({ from, visible, onClose, onTravel, reduceMotion = null, hasCompanion = false, guidedDestination }: {
  from: MapId;
  visible: boolean;
  onClose: () => void;
  onTravel: (to: MapId) => void;
  reduceMotion?: boolean | null;
  hasCompanion?: boolean;
  guidedDestination?: MapId;
}) {
  const { height } = useWindowDimensions();
  const insets = useEffectiveSafeAreaInsets();
  const destinations = visible ? busDestinations(from) : [];
  const guidedMap = destinations.find(({ id }) => id === guidedDestination);
  const otherMaps = destinations.filter(({ id }) => id !== guidedMap?.id);
  return (
    <Modal visible={visible} transparent animationType={reduceMotion === false ? 'slide' : 'none'} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, {
          maxHeight: height - insets.top - Spacing.lg,
          paddingBottom: insets.bottom + Spacing.lg,
          paddingLeft: insets.left + Spacing.lg,
          paddingRight: insets.right + Spacing.lg,
        }]} accessibilityViewIsModal>
          <AppText variant="sectionTitle" accessibilityRole="header" style={styles.title}>마을버스</AppText>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            {guidedMap ? (
              <View style={styles.guide}>
                <AppText variant="body" style={styles.body}>버스에서 내리면 길 안내가 이어져요.</AppText>
                <SeniorButton testID={`bus-to-${guidedMap.id}`} label={`${guidedMap.name} 가는 버스 타기`}
                  variant="accent" onPress={() => onTravel(guidedMap.id)} />
              </View>
            ) : <AppText variant="body" style={styles.body}>어느 마을로 갈까요?</AppText>}
            {hasCompanion ? <AppText variant="body" style={styles.body}>함께 걷는 이웃도 같이 버스에 타요.</AppText> : null}
            {guidedMap && otherMaps.length > 0 ? <AppText variant="bodyStrong" style={styles.title}>다른 행선지</AppText> : null}
            {otherMaps.map((map) => (
              <SeniorButton key={map.id} testID={`bus-to-${map.id}`} label={`${map.name} 가는 버스 타기`}
                variant="secondary" onPress={() => onTravel(map.id)} />
            ))}
          </ScrollView>
          <SeniorButton testID="btn-close-bus" label="정류장으로 돌아가기" variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: '#FBF6EA', borderTopLeftRadius: PixelRadius, borderTopRightRadius: PixelRadius, paddingTop: Spacing.lg, gap: Spacing.sm },
  scroll: { flexShrink: 1, flexGrow: 0 },
  content: { gap: Spacing.sm },
  guide: { gap: Spacing.sm, padding: Spacing.sm, backgroundColor: PixelPalette.hanji, borderWidth: 1, borderColor: PixelPalette.woodLight },
  title: { color: '#182620' },
  body: { color: '#24382B' },
});
