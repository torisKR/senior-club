import { useState } from 'react';
import { Alert, Linking, Switch, View } from 'react-native';

import { AppText, Card, SeniorButton } from '@/components/ui';
import { Spacing, TouchTarget } from '@/constants/theme';
import { getPublicWebPageUrl } from '@/config/public-web-links';
import { useTheme } from '@/hooks/use-theme';
import { useAnalyticsConsent } from './analytics-provider';

export function AnalyticsConsentCard({ prompt = false }: { prompt?: boolean }) {
  const theme = useTheme();
  const { choice, error, choose, available } = useAnalyticsConsent();
  if (!available || (prompt && choice !== 'unknown')) return null;
  return (
    <Card style={{ gap: Spacing.md }} testID="analytics-consent">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: TouchTarget.minimum }}>
        <AppText variant="bodyStrong" style={{ flex: 1 }}>서비스 이용 분석 (선택)</AppText>
        {!prompt && <Switch accessibilityLabel="서비스 이용 분석" value={choice === 'granted'} onValueChange={choose} trackColor={{ false: theme.border, true: theme.primary }} thumbColor={theme.surface} />}
      </View>
      <AppText color="textSecondary">
        시니어클럽은 게임 개선을 위해 보고 있는 게임 화면 이름만 Cloudflare로 보내 조회 횟수를 집계합니다. 이름이나 기기 식별자는 보내지 않습니다.
      </AppText>
      <AppText color="textSecondary">기록은 3개월간 보관합니다. 언제든 끌 수 있고, 끄면 새 전송은 멈추지만 이전 기록은 즉시 삭제되지 않습니다. 동의하지 않아도 모든 기능을 이용할 수 있습니다.</AppText>
      {prompt && <View style={{ gap: Spacing.sm }}>
        <SeniorButton label="동의하지 않음" variant="secondary" onPress={() => choose(false)} />
        <SeniorButton label="동의하고 켜기" variant="secondary" onPress={() => choose(true)} />
      </View>}
      <SeniorButton label="개인정보 처리방침 보기" variant="quiet" onPress={() => {
        void Linking.openURL(getPublicWebPageUrl('privacy')).catch(() => Alert.alert('안내를 열 수 없어요', '네트워크 연결을 확인해 주세요.'));
      }} />
      {error ? <AppText color="danger" accessibilityRole="alert">{error}</AppText> : null}
    </Card>
  );
}

export function AnalyticsSettingsEntry() {
  const { available } = useAnalyticsConsent();
  const [expanded, setExpanded] = useState(false);
  if (!available) return null;
  return (
    <View style={{ gap: Spacing.md }}>
      <SeniorButton
        label={expanded ? '이용 분석 설정 닫기' : '이용 분석 설정'}
        variant="quiet"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
      />
      {expanded && <AnalyticsConsentCard />}
    </View>
  );
}
