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
  const [verifiedAbsent, setVerifiedAbsent] = React.useState(false);
  const [price, setPrice] = React.useState<string | null>(null);
  const [priceLoaded, setPriceLoaded] = React.useState(false);
  const [priceAttempt, setPriceAttempt] = React.useState(0);
  const deps = React.useMemo(() => ({ billing, tokens }), [billing, tokens]);

  const reconcile = React.useCallback(async (isCurrent: () => boolean) => {
    const next = await syncEntitlementStatus(deps);
    if (isCurrent()) {
      setOwned((previous) => next.owned ? true : next.verifiedAbsent ? false : previous);
      setVerifiedAbsent(next.verifiedAbsent);
      setReady(true);
    }
  }, [deps]);
  const [operations] = React.useState(createBillingOperations);

  React.useEffect(() => {
    operations.start(reconcile);
    void operations.refresh();
    return operations.stop;
  }, [operations, reconcile]);
  useBillingReconciliation(operations.refresh, billing);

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
    const outcome = await purchaseRemoveAds(deps);
    if (outcome.status === 'pending' && isCurrent()) setVerifiedAbsent(false);
    if (outcome.status === 'owned') {
      if (isCurrent()) setOwned(true);
      void syncPurchase?.().catch(() => undefined);
    }
    return outcome;
  }, { status: 'failed', code: 'retryable', retryable: true }), [deps, operations, syncPurchase]);

  const restore = React.useCallback(() => operations.run<RestoreOutcome>(async (isCurrent) => {
    try {
      await deps.billing.syncForRestore?.();
      const outcome = await restoreRemoveAds(deps);
      if (isCurrent()) {
        if (outcome.status === 'owned') setOwned(true);
        setVerifiedAbsent(false);
      }
      if (outcome.status === 'owned') void syncPurchase?.().catch(() => undefined);
      return outcome;
    } catch (error) {
      const code = isBillingError(error) ? error.code : 'retryable';
      return { status: 'failed', code, retryable: code === 'retryable' };
    } finally {
      if (isCurrent()) void operations.refresh();
    }
  }, { status: 'failed', code: 'retryable', retryable: true }), [deps, operations, syncPurchase]);

  const value = React.useMemo<BillingContextValue>(
    () => ({ owned, ready, verifiedAbsent, price, priceLoaded, retryPrice, buy, restore }),
    [owned, ready, verifiedAbsent, price, priceLoaded, retryPrice, buy, restore],
  );

  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}
