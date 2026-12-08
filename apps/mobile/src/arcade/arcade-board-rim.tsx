import { StyleSheet, View } from 'react-native';

import { PixelBorder, PixelPalette, PixelRadius } from '@/components/game/pixel-theme';

/** 판의 터치·그림 좌표는 그대로 두고 바깥쪽에만 나무 테를 얹습니다. */
export function ArcadeBoardRim() {
  return <View pointerEvents="none" accessible={false} style={styles.rim} />;
}

const styles = StyleSheet.create({
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: PixelRadius,
    borderWidth: PixelBorder.frame,
    borderColor: PixelPalette.outline,
    boxShadow: `inset 0 0 0 2px ${PixelPalette.woodLight}`,
  },
});
