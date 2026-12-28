import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, SeniorButton } from '@/components/ui';
import { PixelPalette as colors } from '@/components/game/pixel-theme';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { useArcade } from './arcade-store';
import { postcardProgress, type SportKey } from './postcards';

const pictures = [
  require('../../assets/game/rpg/pixel/postcards/dawn.png'),
  require('../../assets/game/rpg/pixel/postcards/noon.png'),
  require('../../assets/game/rpg/pixel/postcards/dusk.png'),
];
const marks = {
  parkGolfClears: require('../../assets/game/rpg/pixel/postcards/flag.png'),
  alkkagiWins: require('../../assets/game/rpg/pixel/postcards/silver.png'),
  sacheonseongClears: require('../../assets/game/rpg/pixel/postcards/plum.png'),
};

function useAlbum() {
  const { state, saveReadProtected, saveConflict, saveWriteFailed } = useArcade();
  return { ...postcardProgress(state), state, unsafe: saveReadProtected || saveConflict || saveWriteFailed };
}

export function PostcardAlbum({ onPlay }: { onPlay: (route: string) => void }) {
  const { current, cards, unsafe } = useAlbum();
  const [index, setIndex] = useState(current.index);
  const card = cards[index];
  return (
    <View style={styles.paper} testID="postcards">
      <AppText variant="bodyStrong" style={styles.caption}>{card.title}</AppText>
      <Image source={pictures[index]} style={{ width: 128, height: 128, alignSelf: 'center', opacity: card.complete ? 1 : 0.5 + card.earned * 0.18 }} accessible={false} />
      <AppText style={styles.caption}>{unsafe ? '기록 저장 확인 필요' : card.complete ? '엽서 완성' : `도장 ${card.earned}/3`}</AppText>
      {card.stamps.map(stamp => (
        <SeniorButton key={stamp.key} testID={`stamp-${stamp.key}`}
          variant={stamp.done ? 'secondary' : 'primary'}
          label={`${stamp.label} · ${stamp.done ? '완료' : stamp.count + '/' + card.goal + stamp.unit}`}
          leftAccessory={<Image source={marks[stamp.key]} style={{ width: 32, height: 32, opacity: stamp.done ? 1 : 0.55 }} accessible={false} />}
          onPress={() => onPlay(stamp.route)} />
      ))}
      {cards.map(other => other.index !== index && other.index <= current.index ? (
        <SeniorButton key={other.index} variant="ghost" label={other.complete ? `${other.title} 다시 보기` : `${other.title} 이어 모으기`} onPress={() => setIndex(other.index)} />
      ) : null)}
    </View>
  );
}

export function PostcardResult({ sport, celebrate }: { sport: SportKey; celebrate: boolean }) {
  const { current, cards, state, unsafe } = useAlbum();
  const reduce = useReduceMotion();
  const milestone = cards.find(c => c.goal === state[sport]);
  const card = milestone && milestone.index <= current.index ? milestone : current;
  const next = current.stamps.find(s => !s.done);
  if (unsafe || !state[sport]) return null;
  return (
    <View style={styles.strip}>
      <Image source={pictures[card.index]} style={{ width: 64, height: 64 }} accessible={false} />
      {card === milestone && celebrate && reduce === false ? <PixelFx name="letter" style={styles.flash} /> : null}
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" style={styles.ink}>{card.title} · {card.complete ? '완성' : `도장 ${card.earned}/3`}</AppText>
        <AppText variant="caption" style={styles.ink}>{next ? `다음 도장 · ${next.label} ${current.goal - next.count}${next.unit}` : '세 장 모두 완성'}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: { gap: 8, padding: 12, borderWidth: 2, borderColor: colors.wood, backgroundColor: 'rgba(247,239,220,0.96)', boxShadow: 'inset 0 2px 0 #FFFDF2, inset 0 -3px 0 #D6BB89' },
  caption: { color: colors.pineDark, textAlign: 'center' },
  ink: { color: colors.pineDark },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderColor: colors.gold, borderWidth: 1, backgroundColor: colors.hanji },
  flash: { position: 'absolute', left: -16, top: -12 },
});
