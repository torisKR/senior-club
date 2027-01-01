import { requireOptionalNativeModule } from 'expo';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';

type Config = { appKey: string; banner: string; testLab: boolean; mac: boolean };
const off = { appKey: '', banner: '' };
export function adConfig() {
  if (__DEV__ || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return off;
  try {
    const raw = requireOptionalNativeModule<{ config(): Config }>('TorisAdsNative')?.config();
    if (!raw || raw.testLab !== false || raw.mac !== false || !raw.appKey || !raw.banner) return off;
    return raw;
  } catch { return off; }
}

let mediation: typeof import('unity-levelplay-mediation') | undefined;
let consent: boolean | undefined;
let initialized: Promise<boolean> | undefined;
let asking: Promise<boolean> | undefined;

function confirm(title: string, body: string, yes: string, no: string) {
  return new Promise<boolean>(resolve => Alert.alert(title, body, [
    { text: no, onPress: () => resolve(false) },
    { text: yes, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

// Grants last only until the app closes. No previous device user's consent is reused on launch.
async function choose(live: () => boolean) {
  consent = false;
  if (await confirm('연령 확인', '만 19세 이상인가요? 답하지 않아도 게임을 계속할 수 있어요.', '만 19세 이상', '미만 또는 건너뛰기') && live()) {
    consent = await confirm('광고 개인정보 선택', 'Unity가 기기 정보와 광고 식별자를 사용해 맞춤 광고를 표시하도록 동의하시나요? 거부해도 게임을 계속할 수 있고 설정에서 철회할 수 있어요.', '동의', '거부') && live();
  }
  if (!consent && mediation) {
    const { LevelPlayPrivacySettings } = mediation;
    await LevelPlayPrivacySettings.setGDPRConsent(false);
    await LevelPlayPrivacySettings.setCCPA(true);
  }
  return consent;
}

export async function startAds(live: () => boolean, settings = false): Promise<boolean> {
  const { appKey } = adConfig();
  if (!appKey || !live()) return false;
  if (settings || consent === undefined || asking) {
    asking ??= choose(live).finally(() => { asking = undefined; });
    if (!await asking) return false;
  }
  if (!consent || !live()) return false;
  mediation ??= await import('unity-levelplay-mediation');
  if (!live() || !consent) return false;
  const { LevelPlay, LevelPlayInitRequest, LevelPlayPrivacySettings, ATTrackingManager, ATTStatus } = mediation;
  if (Platform.OS === 'ios') {
    let status = await ATTrackingManager.getTrackingAuthorizationStatus();
    if (status === ATTStatus.NotDetermined && live() && consent) status = await ATTrackingManager.requestTrackingAuthorization();
    if (status !== ATTStatus.Authorized) return false;
  }
  if (!live() || !consent) return false;
  await LevelPlayPrivacySettings.setCOPPA(false);
  if (!live() || !consent) return false;
  await LevelPlayPrivacySettings.setGDPRConsent(true);
  if (!live() || !consent) return false;
  await LevelPlayPrivacySettings.setCCPA(false);
  if (!live() || !consent) return false;
  initialized ??= new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 30000);
    const done = (ok: boolean) => { clearTimeout(timer); resolve(ok); };
    LevelPlay.init(LevelPlayInitRequest.builder(appKey).build(), {
      onInitSuccess: () => done(true), onInitFailed: () => done(false),
    }).catch(() => done(false));
  });
  return await initialized && live() && consent;
}

/** `value` in currency units. precision: 0 unknown, 1 estimated, 2 publisher defined, 3 exact. */
export type PaidEvent = { value: number; currency: 'USD'; precision: number };
export type AdError = { code: number; message: string };

export function paidEvent(data: {
  revenue?: number | null;
  precision?: string | null;
}): PaidEvent | null {
  const value = data.revenue;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const precision =
    ({ BID: 3, RATE: 2, CPM: 1 } as Record<string, number>)[String(data.precision).toUpperCase()] ??
    0;
  return { value, currency: 'USD', precision };
}
export type BannerAdProps = {
  unitId: string;
  /** Anchored adaptive banner of this width (dp). Without it the 320×50 banner. */
  adaptiveWidth?: number;
  onAdLoaded?: (size: { width: number; height: number }) => void;
  onAdFailedToLoad?: (error: AdError) => void;
  onAdImpression?: () => void;
  onAdClicked?: () => void;
  onPaid?: (paid: PaidEvent) => void;
};

export function BannerAd(props: BannerAdProps) {
  const [size, setSize] = useState<any>(null);
  const view = useRef<any>(null);
  const handlers = useRef(props);
  useLayoutEffect(() => {
    handlers.current = props;
  });

  useEffect(() => {
    let live = true;
    if (!mediation || !consent) return;
    const { LevelPlayAdSize } = mediation;
    const wanted = props.adaptiveWidth
      ? LevelPlayAdSize.createAdaptiveAdSize(Math.floor(props.adaptiveWidth))
      : Promise.resolve(LevelPlayAdSize.BANNER);
    wanted.then(
      (next) => {
        if (live) setSize(next ?? LevelPlayAdSize.BANNER);
      },
      () => {
        if (live) setSize(LevelPlayAdSize.BANNER);
      },
    );
    return () => {
      live = false;
    };
  }, [props.adaptiveWidth]);

  useEffect(() => {
    if (!size) return;
    const timer = setTimeout(() => { if (consent) view.current?.loadAd(); }, 0);
    return () => clearTimeout(timer);
  }, [size]);

  if (!size || !mediation || !consent) return null;
  const { LevelPlayBannerAdView } = mediation;
  return (
    <LevelPlayBannerAdView
      ref={view}
      adUnitId={props.unitId}
      adSize={size}
      placementName={null}
      style={{ width: size.width, height: size.height }}
      listener={{
        onAdLoaded: () => handlers.current.onAdLoaded?.({ width: size.width, height: size.height }),
        onAdLoadFailed: (error: any) =>
          handlers.current.onAdFailedToLoad?.({
            code: error?.errorCode ?? -1,
            message: error?.errorMessage ?? '',
          }),
        onAdDisplayed: () => handlers.current.onAdImpression?.(),
        onAdClicked: () => handlers.current.onAdClicked?.(),
      }}
      impressionDataListener={{
        onImpressionSuccess: (data: any) => {
          const paid = paidEvent(data);
          if (paid) handlers.current.onPaid?.(paid);
        },
      }}
    />
  );
}
