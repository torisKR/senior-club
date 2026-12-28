import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AdsConsent } from 'react-native-google-mobile-ads';
import { bannerEnabled } from './availability';

import { useAdsAllowed } from '@/billing/BillingProvider';

type AdsContextValue = {
  readonly canRequestAds: boolean;
  readonly privacyOptionsRequired: boolean;
  readonly showPrivacyOptions: () => Promise<void>;
};

const AdsContext = createContext<AdsContextValue>({
  canRequestAds: false,
  privacyOptionsRequired: false,
  showPrivacyOptions: async () => undefined,
});

export function AdsProvider({ children }: React.PropsWithChildren): React.ReactElement {
  const eligible = useAdsAllowed();
  const adsAllowed = bannerEnabled() && eligible;
  const [consentCanRequest, setConsentCanRequest] = useState(false);
  const [privacyOptionsRequired, setPrivacyOptionsRequired] = useState(false);
  const initialization = useRef<Promise<unknown> | null>(null);
  const canRequestAds = adsAllowed && consentCanRequest;

  const startSdk = useCallback(async () => {
    const { default: mobileAds } = await import('react-native-google-mobile-ads');
    initialization.current ??= mobileAds().initialize().catch((error: unknown) => {
      initialization.current = null;
      throw error;
    });
    await initialization.current;
  }, []);

  const applyConsent = useCallback(
    (info: Awaited<ReturnType<typeof AdsConsent.getConsentInfo>>, required: string) => {
      setPrivacyOptionsRequired(info.privacyOptionsRequirementStatus === required);
      return info.canRequestAds;
    },
    [],
  );

  useEffect(() => {
    if (!adsAllowed) {
      return;
    }

    let live = true;

    const initialize = async () => {
      const { AdsConsent, AdsConsentPrivacyOptionsRequirementStatus } = await import('react-native-google-mobile-ads');
      if (!live) return;
      let consent;
      try {
        consent = await AdsConsent.gatherConsent();
      } catch {
        // UMP permits requesting only if its stored decision allows it.
        consent = await AdsConsent.getConsentInfo();
      }
      if (!live) return;
      if (!applyConsent(consent, AdsConsentPrivacyOptionsRequirementStatus.REQUIRED)) {
        setConsentCanRequest(false);
        return;
      }
      await startSdk();
      if (live) setConsentCanRequest(true);
    };

    void initialize().catch(() => { if (live) setConsentCanRequest(false); });
    return () => {
      live = false;
    };
  }, [adsAllowed, applyConsent, startSdk]);

  const showPrivacyOptions = useCallback(async () => {
    if (!adsAllowed) return;
    const { AdsConsent, AdsConsentPrivacyOptionsRequirementStatus } = await import('react-native-google-mobile-ads');
    setConsentCanRequest(false);
    const consent = await AdsConsent.showPrivacyOptionsForm();
    const allowed = applyConsent(consent, AdsConsentPrivacyOptionsRequirementStatus.REQUIRED);
    if (adsAllowed && allowed) {
      await startSdk();
      setConsentCanRequest(true);
    }
  }, [adsAllowed, applyConsent, startSdk]);

  const value = useMemo(
    () => ({ canRequestAds, privacyOptionsRequired: adsAllowed && privacyOptionsRequired, showPrivacyOptions }),
    [adsAllowed, canRequestAds, privacyOptionsRequired, showPrivacyOptions],
  );

  return <AdsContext.Provider value={value}>{children}</AdsContext.Provider>;
}

export function useAds(): AdsContextValue {
  return useContext(AdsContext);
}
