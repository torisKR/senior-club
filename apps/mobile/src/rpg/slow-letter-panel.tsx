import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, SeniorButton } from '@/components/ui';
import { PixelFx } from '@/fx/pixel-fx';
import { useReduceMotion } from '@/fx/use-reduce-motion';
import { Spacing } from '@/constants/theme';

import { LETTER_ACTIVITIES, letterReply, type LetterActivity, type LetterEvent, type SlowLetter } from './slow-letter';

const PORTRAIT = require('../../assets/game/rpg/pixel/slow-letter/portrait.png');
export const LETTER_ENVELOPE = require('../../assets/game/rpg/pixel/slow-letter/envelope.png');
export const LETTER_KEEPSAKES = {
  walk: require('../../assets/game/rpg/pixel/slow-letter/walk.png'),
  fishing: require('../../assets/game/rpg/pixel/slow-letter/fishing.png'),
  garden: require('../../assets/game/rpg/pixel/slow-letter/garden.png'),
} as const;

const activities: readonly LetterActivity[] = ['walk', 'fishing', 'garden'];

export function SlowLetterPanel({ letter, onUpdate, onGuide, onRetry, saveReady }: {
  letter: SlowLetter;
  onUpdate: (event: LetterEvent) => boolean;
  onGuide: (activity: LetterActivity | 'home') => void;
  onRetry: () => void;
  saveReady: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const [effect, setEffect] = useState(false);
  const [changing, setChanging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const update = (event: LetterEvent) => {
    if (!onUpdate(event)) {
      setNotice('편지 기록을 저장하지 못했어요. 저장을 확인한 뒤 다시 해 보세요.');
      return;
    }
    setNotice(null);
    setChanging(false);
    if (event.kind === 'read_reply' && reduceMotion === false) setEffect(true);
  };

  return (
    <View testID="slow-letter-panel" style={styles.page}>
      <AppText variant="caption" style={styles.eyebrow}>청솔마을 · 김 이장의 편지</AppText>
      <View style={styles.paper}>
        {letter.phase === 'invited' || letter.phase === 'chosen' ? (
          <>
            <Image source={PORTRAIT} style={styles.portrait} contentFit="contain" accessible={false} />
            <AppText variant="sectionTitle" style={styles.ink}>오늘은 자네가 고르면 좋겠어</AppText>
            <AppText variant="body" style={styles.ink}>쉰둘의 나는, 출근하지 않는 아침에도 습관처럼 도시락을 쌌다. 책상 위의 빈 시간이 낯설었다.</AppText>
            <AppText variant="body" style={styles.ink}>김 이장 “늦지 않으려고 걷던 길 말고, 그냥 걷고 싶은 길은 어디인가?”</AppText>
          </>
        ) : (
          <>
            <View style={styles.emblem} pointerEvents="none">
              <Image source={LETTER_KEEPSAKES[letter.outcome.activity]} style={styles.keepsake} contentFit="contain" accessible={false} />
              {effect && reduceMotion === false ? (
                <PixelFx name="letter" scale={0.75} onDone={() => setEffect(false)} style={styles.glow} />
              ) : null}
            </View>
            <AppText variant="sectionTitle" style={styles.ink}>한 걸음도 자네의 시간이네</AppText>
            <AppText variant="body" style={styles.ink}>{letterReply(letter.outcome)}</AppText>
            {letter.phase === 'complete' ? (
              <AppText testID="slow-letter-completed" variant="bodyStrong" style={styles.ink}>
                집 선반에 {LETTER_ACTIVITIES[letter.outcome.activity].keepsake}을 남겼어요. 언제든 이 답장을 다시 읽을 수 있어요.
              </AppText>
            ) : null}
          </>
        )}
      </View>
      {notice ? <AppText variant="bodyStrong" style={styles.eyebrow} accessibilityLiveRegion="polite">{notice}</AppText> : null}
      {!saveReady ? <SeniorButton label="기존 저장 다시 열기" variant="secondary" onPress={onRetry} /> : null}
      {letter.phase === 'invited' || (letter.phase === 'chosen' && changing) ? (
        <>
          <AppText variant="body" style={styles.ink}>하나만 골라요. 기한도 점수도 없어요.</AppText>
          {activities.map((activity) => (
            <SeniorButton key={activity} testID={`slow-letter-choose-${activity}`} label={LETTER_ACTIVITIES[activity].label}
              variant="secondary" disabled={!saveReady || (letter.phase === 'chosen' && letter.activity === activity)}
              onPress={() => update({ kind: 'choose', activity })} />
          ))}
        </>
      ) : letter.phase === 'chosen' ? (
        <>
          <AppText variant="bodyStrong" style={styles.ink}>{LETTER_ACTIVITIES[letter.activity].label}</AppText>
          <AppText variant="body" style={styles.ink}>{LETTER_ACTIVITIES[letter.activity].hint}</AppText>
          <SeniorButton testID="slow-letter-guide" label="가는 길 보기" variant="primary" onPress={() => onGuide(letter.activity)} />
          <SeniorButton testID="slow-letter-change" label="다른 활동 고르기" variant="secondary" onPress={() => setChanging(true)} />
        </>
      ) : letter.phase === 'reply' ? (
        <SeniorButton testID="slow-letter-read-reply" label="기념품을 집 선반에 두기" variant="primary" disabled={!saveReady}
          onPress={() => update({ kind: 'read_reply' })} />
      ) : (
        <SeniorButton testID="slow-letter-home" label="집에 가는 길 보기" variant="primary" onPress={() => onGuide('home')} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.md },
  paper: { gap: Spacing.sm, borderWidth: 2, borderColor: '#A87B4F', backgroundColor: '#F7EFDC', padding: Spacing.md },
  portrait: { width: 88, height: 88, borderWidth: 2, borderColor: '#8A5A2B' },
  ink: { color: '#24382B' },
  eyebrow: { color: '#713A27' },
  emblem: { width: 84, minHeight: 64, alignItems: 'center', justifyContent: 'center' },
  keepsake: { width: 64, height: 64 },
  glow: { position: 'absolute', opacity: 0.40 },
});
