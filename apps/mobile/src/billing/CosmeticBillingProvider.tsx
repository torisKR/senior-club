import React from 'react';

import { CosmeticCheckout } from './BillingProvider';

import type { BillingPort, TokenStore } from './billing-port';
import { COSMETIC_PRODUCTS, type CosmeticProductId } from './cosmetic-products';
import { purchaseNonConsumable, restoreNonConsumable, syncEntitlementStatus, type PurchaseOutcome } from './remove-ads';
import { createBillingOperations } from './billing-operations';
import { useBillingReconciliation } from './use-billing-reconciliation';

export type CosmeticState = { owned: boolean; ready: boolean; price: string | null; priceLoaded: boolean };
export type CosmeticStates = Record<CosmeticProductId, CosmeticState>;
export type CosmeticStores = Record<CosmeticProductId, TokenStore>;

function emptyStates(): CosmeticStates {
  return Object.fromEntries(COSMETIC_PRODUCTS.map(({ id }) => [id, {
    owned: false, ready: false, price: null, priceLoaded: false,
  }])) as CosmeticStates;
}

type CosmeticBillingValue = {
  readonly verifiedAbsent: boolean;
  readonly items: CosmeticStates;
  readonly buy: (id: CosmeticProductId) => Promise<PurchaseOutcome>;
  readonly restore: () => Promise<{ restored: number; failed: number }>;
  readonly retryPrice: (id: CosmeticProductId) => void;
};

const CosmeticBillingContext = React.createContext<CosmeticBillingValue>({
  verifiedAbsent: false,
  items: emptyStates(),
  buy: async () => ({ status: 'failed', code: 'unavailable', retryable: true }),
  restore: async () => ({ restored: 0, failed: COSMETIC_PRODUCTS.length }),
  retryPrice: () => undefined,
});

export function useCosmeticBilling(): CosmeticBillingValue {
  return React.useContext(CosmeticBillingContext);
}

export function CosmeticBillingProvider({
  billing, stores, syncPurchase, children,
}: React.PropsWithChildren<{
  billing: BillingPort;
  stores: CosmeticStores;
  syncPurchase?: () => Promise<void>;
}>): React.ReactElement {
  const beginCheckout = React.useContext(CosmeticCheckout);
  const [items, setItems] = React.useState<CosmeticStates>(emptyStates);
  const [verifiedAbsent, setVerifiedAbsent] = React.useState(false);
  const generation = React.useRef(0);
  const invalidate = React.useCallback(() => {
    generation.current++;
    setVerifiedAbsent(false);
  }, []);
  const mounted = React.useRef(false);

  const update = React.useCallback((id: CosmeticProductId, patch: Partial<CosmeticState>) => {
    if (!mounted.current) return;
    setItems((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }, []);

  const retryPrice = React.useCallback((id: CosmeticProductId) => {
    update(id, { price: null, priceLoaded: false });
    void billing.productPrice(id).catch(() => null).then((price) => update(id, { price, priceLoaded: true }));
  }, [billing, update]);

  const reconcile = React.useCallback(async (isCurrent: () => boolean) => {
    const stamp = generation.current;
    const results = await Promise.all(COSMETIC_PRODUCTS.map(async ({ id }) => ({
      id, ...await syncEntitlementStatus({ billing, tokens: stores[id] }, id),
    })));
    if (!isCurrent()) return;
    setVerifiedAbsent(stamp === generation.current && results.every(result => result.verifiedAbsent));
    setItems((current) => {
      const next = { ...current };
      for (const { id, owned, verifiedAbsent } of results) {
        next[id] = { ...current[id], owned: owned || (!verifiedAbsent && current[id].owned), ready: true };
      }
      return next;
    });
  }, [billing, stores]);
  const [operations] = React.useState(createBillingOperations);

  React.useEffect(() => {
    mounted.current = true;
    operations.start(reconcile);
    void operations.refresh();
    for (const { id } of COSMETIC_PRODUCTS) retryPrice(id);
    return () => {
      mounted.current = false;
      operations.stop();
    };
  }, [operations, reconcile, retryPrice]);
  useBillingReconciliation(operations.refresh, billing, invalidate);

  const buy = React.useCallback(async (id: CosmeticProductId): Promise<PurchaseOutcome> => {
    if (!items[id].ready || !items[id].price) {
      return { status: 'failed', code: 'retryable', retryable: true };
    }
    return operations.run<PurchaseOutcome>(async (isCurrent) => {
      invalidate();
      const finish = beginCheckout?.();
      const result = await purchaseNonConsumable({ billing, tokens: stores[id] }, id);
      if (result.status === 'cancelled') void operations.refresh();
      finish?.(result.status === 'owned' || result.status === 'cancelled');
      if (result.status === 'owned') {
        if (isCurrent()) update(id, { owned: true });
        void syncPurchase?.().catch(() => undefined);
      }
      return result;
    }, { status: 'failed', code: 'retryable', retryable: true });
  }, [invalidate, beginCheckout, billing, stores, items, operations, syncPurchase, update]);

  const restore = React.useCallback(() => operations.run(async (isCurrent) => {
    invalidate();
    const finish = beginCheckout?.();
    try { await billing.syncForRestore?.(); }
    catch {
      finish?.(false);
      return { restored: 0, failed: COSMETIC_PRODUCTS.length };
    }
    let restored = 0;
    let failed = 0;
    for (const { id } of COSMETIC_PRODUCTS) {
      const result = await restoreNonConsumable({ billing, tokens: stores[id] }, id);
      if (result.status === 'failed') { failed += 1; continue; }
      const owned = result.status === 'owned';
      if (owned) restored += 1;
      if (isCurrent()) update(id, { owned, ready: true });
    }
    if (restored) void syncPurchase?.().catch(() => undefined);
    if (!failed && !restored) void operations.refresh();
    finish?.(failed === 0);
    return { restored, failed };
  }, { restored: 0, failed: COSMETIC_PRODUCTS.length }), [invalidate, beginCheckout, billing, stores, operations, syncPurchase, update]);

  const value = React.useMemo(() => ({ verifiedAbsent, items, buy, restore, retryPrice }), [verifiedAbsent, items, buy, restore, retryPrice]);
  return <CosmeticBillingContext.Provider value={value}>{children}</CosmeticBillingContext.Provider>;
}
