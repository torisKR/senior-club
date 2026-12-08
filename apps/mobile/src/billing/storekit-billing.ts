import {
  currentEntitlementIOS, fetchProducts, finishTransaction, getPendingTransactionsIOS, initConnection,
  purchaseErrorListener, purchaseUpdatedListener, requestPurchase, syncIOS, type Purchase, type PurchaseIOS,
} from 'expo-iap';

import { BillingError, type BillingPort, type BillingPurchase } from './billing-port';
import { mapVendorErrorCode } from './expo-iap-mapping';
import { configuredIOSProducts, type IOSProductMap } from './ios-product-map';
import { REMOVE_ADS_PRODUCT_ID } from './product';

function applePurchase(purchase: Purchase): purchase is PurchaseIOS {
  return purchase.store === 'apple';
}

function verifiedPurchase(purchase: PurchaseIOS, sku: string): boolean {
  return purchase.productId === sku && purchase.purchaseState === 'purchased' &&
    purchase.revocationDateIOS == null && typeof purchase.transactionId === 'string' &&
    purchase.transactionId.trim() !== '';
}

function toStoreError(error: unknown, sku: string): BillingError {
  if (error instanceof BillingError) return error;
  const code = (error as { code?: string } | null)?.code;
  return new BillingError(mapVendorErrorCode(code), sku);
}

export function createStoreKitBilling(
  products: IOSProductMap | null = configuredIOSProducts(),
  recordPurchase?: (sku: string) => Promise<void>,
): BillingPort {
  let connection: Promise<void> | null = null;
  let activeOperation = false;
  let restorePromise: Promise<void> | null = null;
  const pending = new Set<string>();
  const listeners = new Set<() => void>();
  let transactionSubscription: ReturnType<typeof purchaseUpdatedListener> | null = null;
  const mappedSkus = new Set(products?.values());
  const notify = () => listeners.forEach((listener) => listener());

  const skuFor = (id: string): string => {
    const sku = products?.get(id);
    if (!sku) throw new BillingError('unavailable', 'App Store product mapping is unavailable');
    return sku;
  };

  const connect = async (): Promise<void> => {
    if (!products) throw new BillingError('unavailable', 'App Store product mapping is unavailable');
    connection ??= initConnection()
      .then((ok) => { if (!ok) throw new BillingError('retryable', 'StoreKit connection failed'); })
      .catch((error: unknown) => {
        connection = null;
        throw toStoreError(error, 'StoreKit');
      });
    return connection;
  };

  const loadProduct = async (sku: string) => {
    await connect();
    const items = await fetchProducts({ skus: [sku], type: 'in-app' });
    // Do not offer or charge a consumable accidentally misconfigured in App Store Connect.
    return items?.find((item) => item.id === sku && item.platform === 'ios' &&
      item.type === 'in-app' && item.typeIOS === 'non-consumable');
  };

  const finishInFlight = new Map<string, Promise<void>>();
  const recorded = new Set<string>();
  return {
    connect,

    async productPrice(id) {
      try { return (await loadProduct(skuFor(id)))?.displayPrice?.trim() || null; }
      catch { return null; }
    },

    async ownedTokens(id = REMOVE_ADS_PRODUCT_ID) {
      try {
        const sku = skuFor(id);
        await connect();
        // StoreKit 2 supplies current, verified entitlements. This does not prompt for credentials.
        const purchase = await currentEntitlementIOS(sku);
        if (purchase && applePurchase(purchase) && verifiedPurchase(purchase, sku)) {
          pending.delete(sku);
          return { status: 'ok', tokens: [purchase.transactionId] };
        }
        if (purchase && (!applePurchase(purchase) || purchase.productId !== sku ||
          (purchase.revocationDateIOS == null && purchase.purchaseState !== 'pending'))) {
          return { status: 'unavailable' };
        }
        return pending.has(sku) || purchase?.purchaseState === 'pending'
          ? { status: 'ok', tokens: [], pending: true } : { status: 'ok', tokens: [] };
      } catch {
        return { status: 'unavailable' };
      }
    },

    async buy(id) {
      const sku = skuFor(id);
      if (pending.has(sku)) throw new BillingError('deferred', sku);
      if (activeOperation || restorePromise) throw new BillingError('retryable', 'Another StoreKit operation is in progress');
      activeOperation = true;
      try {
        if (!await loadProduct(sku)) throw new BillingError('product-invalid', sku);
        return await new Promise<BillingPurchase>((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout>;
          const close = () => {
            settled = true;
            clearTimeout(timer);
            updates.remove();
            errors.remove();
          };
          const fail = (error: unknown) => {
            if (settled) return;
            const mapped = toStoreError(error, sku);
            if (mapped.code === 'deferred') pending.add(sku);
            close();
            reject(mapped);
          };
          const handle = (purchase: Purchase) => {
            if (settled || !applePurchase(purchase) || purchase.productId !== sku) return;
            if (purchase.purchaseState === 'pending') {
              fail(new BillingError('deferred', sku));
            } else if (verifiedPurchase(purchase, sku)) {
              close();
              resolve({ productId: id, purchaseToken: purchase.transactionId, isPending: false });
            }
          };
          const updates = purchaseUpdatedListener(handle);
          const errors = purchaseErrorListener((error) => {
            if (!error.productId || error.productId === sku) fail(error);
          });
          timer = setTimeout(() => fail(new BillingError('retryable', sku)), 120_000);
          void requestPurchase({
            type: 'in-app', request: { apple: { sku, andDangerouslyFinishTransactionAutomatically: false } },
          }).then((result) => {
            if (Array.isArray(result)) result.forEach(handle);
            else if (result) handle(result);
          }, fail);
        });
      } catch (error) {
        throw toStoreError(error, sku);
      } finally {
        activeOperation = false;
      }
    },

    async finish(purchase) {
      if (purchase.isPending) throw new BillingError('deferred', purchase.productId);
      const sku = skuFor(purchase.productId);
      const key = `${sku}:${purchase.purchaseToken}`;
      const existing = finishInFlight.get(key);
      if (existing) return existing;
      const finishing = (async () => {
        await connect();
        // Current entitlements include finished transactions. Only send finish for an
        // exact match from Transaction.unfinished, after the purchase path grants access.
        const unfinished = await getPendingTransactionsIOS();
        const raw = unfinished.find((item) => applePurchase(item) && verifiedPurchase(item, sku) &&
          item.transactionId === purchase.purchaseToken);
        if (!raw) return;
        if (recordPurchase && !recorded.has(key)) {
          // RevenueCat SK2 observer looks up the unfinished transaction. It is
          // best-effort and cannot block StoreKit finish or grant/revoke access.
          let timeout: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            recordPurchase(sku).then(() => { recorded.add(key); }),
            new Promise<void>((resolve) => { timeout = setTimeout(resolve, 3000); }),
          ]).catch(() => undefined).finally(() => clearTimeout(timeout));
        }
        await finishTransaction({ purchase: raw, isConsumable: false });
      })().finally(() => finishInFlight.delete(key));
      finishInFlight.set(key, finishing);
      return finishing;
    },

    async syncForRestore() {
      if (activeOperation) throw new BillingError('retryable', 'A StoreKit purchase is in progress');
      restorePromise ??= (async () => {
        await connect();
        if (!await syncIOS()) throw new BillingError('retryable', 'App Store sync failed');
      })().catch((error: unknown) => { throw toStoreError(error, 'AppStore.sync'); })
        .finally(() => { restorePromise = null; });
      await restorePromise;
    },

    subscribeReconciliation(listener) {
      listeners.add(listener);
      if (products && !transactionSubscription) {
        transactionSubscription = purchaseUpdatedListener((purchase) => {
          if (!applePurchase(purchase) || !mappedSkus.has(purchase.productId)) return;
          if (purchase.purchaseState === 'pending') pending.add(purchase.productId);
          else pending.delete(purchase.productId);
          notify();
        });
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          transactionSubscription?.remove();
          transactionSubscription = null;
        }
      };
    },
  };
}
