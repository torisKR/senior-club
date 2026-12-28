import React from 'react';
import { AppState, Platform } from 'react-native';

import { createAcknowledgementRetryBilling } from './acknowledgement-retry';
import { BillingProvider } from './BillingProvider';
import { createExpoIapBilling } from './expo-iap-billing';
import { createStoreKitBilling } from './storekit-billing';
import { createCosmeticTokenStore, createPlusTokenStore } from './plus-token-store';
import { COSMETIC_PRODUCTS } from './cosmetic-products';
import { CosmeticBillingProvider, type CosmeticStores } from './CosmeticBillingProvider';
import { createObserverSync } from './observer-sync';
import { initializeRevenueCatObserver, recordRevenueCatIOSPurchase, syncRevenueCatPurchase } from './revenuecat-observer';

export function AppBillingProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  const { billing, retry } = React.useMemo(() => {
    const delegate = Platform.OS === 'ios'
      ? createStoreKitBilling(undefined, recordRevenueCatIOSPurchase)
      : createExpoIapBilling();
    const retry = Platform.OS === 'android' ? createAcknowledgementRetryBilling(delegate) : null;
    return { billing: retry?.billing ?? delegate, retry };
  }, []);
  const observer = React.useMemo(() => createObserverSync(syncRevenueCatPurchase), []);
  const tokens = React.useMemo(() => createPlusTokenStore(), []);
  const cosmeticStores = React.useMemo(() => Object.fromEntries(
    COSMETIC_PRODUCTS.map(({ id }) => [id, createCosmeticTokenStore(id)]),
  ) as CosmeticStores, []);

  React.useEffect(() => {
    void initializeRevenueCatObserver().catch(() => undefined);
  }, []);

  React.useEffect(() => {
    void observer.retry().catch(() => undefined);
    retry?.start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      retry?.retryNow();
      void observer.retry().catch(() => undefined);
    });
    return () => { subscription.remove(); retry?.stop(); };
  }, [retry, observer]);

  return (
    <BillingProvider billing={billing} tokens={tokens} syncPurchase={observer.request}>
      <CosmeticBillingProvider billing={billing} stores={cosmeticStores} syncPurchase={observer.request}>
        {children}
      </CosmeticBillingProvider>
    </BillingProvider>
  );
}
