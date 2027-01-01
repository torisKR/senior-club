import React from 'react';

import { isBillingError, type BillingPort, type TokenStore } from './billing-port';
import type { PurchaseOutcome, RestoreOutcome } from './remove-ads';
import { purchaseRemoveAds, restoreRemoveAds, syncEntitlementStatus } from './remove-ads';
import { REMOVE_ADS_PRODUCT_ID } from './product';
import { createBillingOperations } from './billing-operations';
import { useBillingReconciliation } from './use-billing-reconciliation';

export type BillingContextValue = {
  readonly owned: boolean;
  readonly ready: boolean;
  readonly verifiedAbsent: boolean;
  readonly price: string | null;
  readonly priceLoaded: boolean;
  readonly retryPrice: () => void;
  readonly buy: () => Promise<PurchaseOutcome>;
  readonly restore: () => Promise<RestoreOutcome>;
};

const BillingContext = React.createContext<BillingContextValue | null>(null);

export const CosmeticCheckout = React.createContext<(() => (settled: boolean) => void) | null>(null);

export function useBilling(): BillingContextValue {
  const value = React.useContext(BillingContext);
  if (value === null) {
    throw new Error('useBilling must be called inside a BillingProvider');
  }
  return value;
}

export function useAdsAllowed(): boolean {
  const value = React.useContext(BillingContext);
  if (value === null) return false;
  return value.ready && value.verifiedAbsent && !value.owned;
}

export type BillingProviderProps = {
  readonly children?: React.ReactNode;
  readonly billing: BillingPort;
  readonly tokens: TokenStore;
  readonly syncPurchase?: () => Promise<void>;
};

export function BillingProvider({
  children,
  billing,
  tokens,
  syncPurchase,
}: BillingProviderProps): React.ReactElement {
  const [owned, setOwned] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const verificationGeneration = React.useRef(0);
  const [verifiedAt, setVerifiedAt] = React.useState<number | null>(null);
  const invalidate = React.useCallback(() => {
    verificationGeneration.current += 1;
    setVerifiedAt(null);
    return verificationGeneration.current;
  }, []);
  const cosmeticBusy = React.useRef(false);
  const verifiedAbsent = verifiedAt !== null;
  const [price, setPrice] = React.useState<string | null>(null);
  const [priceLoaded, setPriceLoaded] = React.useState(false);
  const [priceAttempt, setPriceAttempt] = React.useState(0);
  const deps = React.useMemo(() => ({ billing, tokens }), [billing, tokens]);

  const reconcile = React.useCallback(async (isCurrent: () => boolean) => {
    const generation = invalidate();
    const next = await syncEntitlementStatus(deps);
    if (isCurrent()) {
      setOwned((previous) => next.owned ? true : next.verifiedAbsent ? false : previous);
      setVerifiedAt(next.verifiedAbsent && !cosmeticBusy.current && generation === verificationGeneration.current ? generation : null);
      setReady(true);
    }
  }, [deps, invalidate]);
  const [operations] = React.useState(createBillingOperations);

  const beginCosmetic = React.useCallback(() => {
    cosmeticBusy.current = true;
    invalidate();
    return (settled: boolean) => {
      cosmeticBusy.current = false;
      invalidate();
      if (settled) void operations.refresh();
    };
  }, [invalidate, operations]);

  React.useLayoutEffect(() => {
    operations.start(reconcile);
    void operations.refresh();
    return () => { verificationGeneration.current += 1; operations.stop(); };
  }, [operations, reconcile]);
  useBillingReconciliation(operations.refresh, billing, invalidate);

  React.useEffect(() => {
    let live = true;
    void billing.productPrice(REMOVE_ADS_PRODUCT_ID).catch(() => null).then((next) => {
      if (!live) return;
      setPrice(next);
      setPriceLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [billing, priceAttempt]);

  const retryPrice = React.useCallback(() => {
    setPriceLoaded(false);
    setPriceAttempt((attempt) => attempt + 1);
  }, []);

  const buy = React.useCallback(() => operations.run<PurchaseOutcome>(async (isCurrent) => {
    invalidate();
    const outcome = await purchaseRemoveAds(deps);
    if (outcome.status === 'cancelled' && isCurrent()) void operations.refresh();
    if (outcome.status === 'owned') {
      if (isCurrent()) setOwned(true);
      void syncPurchase?.().catch(() => undefined);
    }
    return outcome;
  }, { status: 'failed', code: 'retryable', retryable: true }), [deps, invalidate, operations, syncPurchase]);

  const restore = React.useCallback(() => operations.run<RestoreOutcome>(async (isCurrent) => {
    try {
      // Invalidate callbacks before React commits, even if a fast restore finds no purchase.
      const generation = invalidate();
      await deps.billing.syncForRestore?.();
      const outcome = await restoreRemoveAds(deps);
      if (isCurrent()) {
        if (outcome.status !== 'failed') setOwned(outcome.status === 'owned');
        setVerifiedAt(outcome.status === 'none' && !cosmeticBusy.current && generation === verificationGeneration.current ? generation : null);
      }
      if (outcome.status === 'owned') void syncPurchase?.().catch(() => undefined);
      return outcome;
    } catch (error) {
      const code = isBillingError(error) ? error.code : 'retryable';
      return { status: 'failed', code, retryable: code === 'retryable' };
    }
  }, { status: 'failed', code: 'retryable', retryable: true }), [deps, invalidate, operations, syncPurchase]);

  const value = React.useMemo<BillingContextValue>(
    () => ({ owned, ready, verifiedAbsent, price, priceLoaded, retryPrice, buy, restore }),
    [owned, ready, verifiedAbsent, price, priceLoaded, retryPrice, buy, restore],
  );

  return (
    <BillingContext.Provider value={value}>
      <CosmeticCheckout.Provider value={beginCosmetic}>{children}</CosmeticCheckout.Provider>
    </BillingContext.Provider>
  );
}
