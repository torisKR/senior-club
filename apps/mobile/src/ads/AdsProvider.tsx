import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useCosmeticBilling } from '@/billing/CosmeticBillingProvider';
import { bannerEnabled } from './availability';

import { useAdsAllowed } from '@/billing/BillingProvider';

type AdsContextValue = {
  readonly setVisible: (visible: boolean) => void;
  readonly canRequestAds: boolean;
  readonly privacyOptionsRequired: boolean;
  readonly showPrivacyOptions: () => Promise<void>;
};

const AdsContext = createContext<AdsContextValue>({
  setVisible: () => {},
  canRequestAds: false,
  privacyOptionsRequired: false,
  showPrivacyOptions: async () => undefined,
});

export function AdsProvider({ children }: React.PropsWithChildren): React.ReactElement {
  const eligible = useAdsAllowed();
  const cosmetics = useCosmeticBilling();
  const adsAllowed = bannerEnabled() && eligible && cosmetics.verifiedAbsent;
  const [visible, setVisible] = useState(false);
  const [started, setStarted] = useState(false);
  const generation = React.useRef(0);

  const initialize = useCallback(async (settings = false) => {
    if (!adsAllowed) return;
    const stamp = ++generation.current;
    const live = () => stamp === generation.current;
    setStarted(false);
    const { startAds } = await import('./levelplay');
    if (!live()) return;
    const ok = await startAds(live, settings);
    if (live()) setStarted(ok);
  }, [adsAllowed]);

  React.useLayoutEffect(() => {
    if (visible) void initialize().catch(() => undefined);
    else setStarted(false);
    return () => { generation.current++; };
  }, [visible, initialize]);

  const showPrivacyOptions = useCallback(() => initialize(true), [initialize]);
  const value = useMemo(
    () => ({ setVisible, canRequestAds: visible && adsAllowed && started, privacyOptionsRequired: adsAllowed, showPrivacyOptions }),
    [visible, adsAllowed, started, showPrivacyOptions],
  );

  return <AdsContext.Provider value={value}>{children}</AdsContext.Provider>;
}

export function useAds(): AdsContextValue {
  return useContext(AdsContext);
}
