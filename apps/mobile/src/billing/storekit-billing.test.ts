import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COSMETIC_PRODUCTS } from './cosmetic-products';
import { createIOSProductMap } from './ios-product-map';
import { REMOVE_ADS_PRODUCT_ID } from './product';
import { purchaseRemoveAds, restoreRemoveAds, syncEntitlementStatus } from './remove-ads';
import { createStoreKitBilling } from './storekit-billing';

type FixtureTransaction = {
  store: 'apple' | 'google'; productId: string; transactionId: string;
  purchaseState: 'purchased' | 'pending'; purchaseToken: string; revocationDateIOS?: number;
};
const native = vi.hoisted(() => ({
  currentEntitlementIOS: vi.fn(), fetchProducts: vi.fn(), finishTransaction: vi.fn(), getPendingTransactionsIOS: vi.fn(),
  initConnection: vi.fn(), purchaseErrorListener: vi.fn(), purchaseUpdatedListener: vi.fn(), requestPurchase: vi.fn(), syncIOS: vi.fn(),
  updates: new Set<(purchase: FixtureTransaction) => void>(),
}));

vi.mock('expo-iap', () => native);

const appleSkus = ['fixture.ios.removeads', 'fixture.ios.nacre', 'fixture.ios.celadon', 'fixture.ios.plum'];
const products = createIOSProductMap(appleSkus)!;
const appleSku = appleSkus[0];
const paid: FixtureTransaction = {
  store: 'apple', productId: appleSku, transactionId: '2000000007',
  purchaseToken: 'do-not-persist-signed-jws-fixture', purchaseState: 'purchased',
};

beforeEach(() => {
  vi.resetAllMocks();
  native.updates.clear();
  native.initConnection.mockResolvedValue(true);
  native.currentEntitlementIOS.mockResolvedValue(null);
  native.fetchProducts.mockImplementation(async ({ skus }) =>
    [{ id: skus[0], platform: 'ios', type: 'in-app', typeIOS: 'non-consumable', displayPrice: '₩4,400' }]);
  native.getPendingTransactionsIOS.mockResolvedValue([]);
  native.purchaseErrorListener.mockImplementation(() => ({ remove: vi.fn() }));
  native.purchaseUpdatedListener.mockImplementation((listener) => {
    native.updates.add(listener);
    return { remove: () => native.updates.delete(listener) };
  });
  native.syncIOS.mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

describe('StoreKit 2 senior club catalog', () => {
  it('requires an explicit, complete, distinct iOS catalog and never falls back to Play SKUs', async () => {
    expect(createIOSProductMap([...appleSkus.slice(0, -1), appleSku])).toBeNull();
    expect(createIOSProductMap([...appleSkus.slice(0, -1), undefined])).toBeNull();
    const unconfigured = createStoreKitBilling(null);
    expect(await unconfigured.productPrice(REMOVE_ADS_PRODUCT_ID)).toBeNull();
    expect(await unconfigured.ownedTokens()).toEqual({ status: 'unavailable' });
    expect(native.initConnection).not.toHaveBeenCalled();
    const billing = createStoreKitBilling(products);
    for (const [index, cosmetic] of COSMETIC_PRODUCTS.entries()) {
      expect(await billing.productPrice(cosmetic.id)).toBe('₩4,400');
      expect(native.fetchProducts).toHaveBeenLastCalledWith({ skus: [appleSkus[index + 1]], type: 'in-app' });
    }
  });

  it('refuses the purchase before showing checkout if a SKU was entered as consumable', async () => {
    native.fetchProducts.mockResolvedValue([{ id: appleSku, platform: 'ios', type: 'in-app', typeIOS: 'consumable', displayPrice: '$1' }]);
    const billing = createStoreKitBilling(products);
    expect(await billing.productPrice(REMOVE_ADS_PRODUCT_ID)).toBeNull();
    await expect(billing.buy(REMOVE_ADS_PRODUCT_ID)).rejects.toMatchObject({ code: 'product-invalid' });
    expect(native.requestPurchase).not.toHaveBeenCalled();
  });

  it('grants, observes the exact Apple SKU and finishes once, with no JWS persisted', async () => {
    const events: string[] = [];
    const record = vi.fn(async () => { events.push('observe'); throw new Error('observer unreachable'); });
    native.requestPurchase.mockResolvedValue([paid]);
    native.getPendingTransactionsIOS.mockResolvedValue([paid]);
    native.finishTransaction.mockImplementation(async () => {
      events.push('finish');
      native.getPendingTransactionsIOS.mockResolvedValue([]);
    });
    const billing = createStoreKitBilling(products, record);
    const tokens = { get: async () => null, set: vi.fn(async () => { events.push('grant'); }), clear: vi.fn() };
    expect(await purchaseRemoveAds({ billing, tokens })).toEqual({ status: 'owned' });
    expect(native.requestPurchase).toHaveBeenCalledExactlyOnceWith({
      type: 'in-app', request: { apple: { sku: appleSku, andDangerouslyFinishTransactionAutomatically: false } },
    });
    expect(tokens.set).toHaveBeenCalledExactlyOnceWith(paid.transactionId);
    expect(record).toHaveBeenCalledExactlyOnceWith(appleSku);
    expect(native.finishTransaction).toHaveBeenCalledExactlyOnceWith({ purchase: paid, isConsumable: false });
    expect(events).toEqual(['grant', 'observe', 'finish']);

    native.currentEntitlementIOS.mockResolvedValue(paid);
    expect(await syncEntitlementStatus({ billing, tokens })).toMatchObject({ owned: true });
    expect(native.finishTransaction).toHaveBeenCalledTimes(1);
    expect(native.syncIOS).not.toHaveBeenCalled();
  });

  it('never finishes a different SKU, revoked transaction, or pending transaction', async () => {
    native.getPendingTransactionsIOS.mockResolvedValue([
      { ...paid, purchaseState: 'pending' }, { ...paid, revocationDateIOS: 123 },
      { ...paid, productId: appleSkus[1] }, { ...paid, transactionId: 'other-transaction' },
    ]);
    const billing = createStoreKitBilling(products);
    await billing.finish({ productId: REMOVE_ADS_PRODUCT_ID, purchaseToken: paid.transactionId, isPending: false });
    await expect(billing.finish({ productId: REMOVE_ADS_PRODUCT_ID, purchaseToken: paid.transactionId, isPending: true }))
      .rejects.toMatchObject({ code: 'deferred' });
    expect(native.finishTransaction).not.toHaveBeenCalled();
  });

  it('keeps deferred purchases out of entitlements and notifies when approved', async () => {
    const billing = createStoreKitBilling(products);
    const notify = vi.fn();
    const unsubscribe = billing.subscribeReconciliation!(notify);
    native.requestPurchase.mockRejectedValue({ code: 'deferred-payment' });
    const tokens = { get: async () => null, set: vi.fn(), clear: vi.fn() };
    expect(await purchaseRemoveAds({ billing, tokens })).toEqual({ status: 'pending' });
    expect(await billing.ownedTokens()).toEqual({ status: 'ok', tokens: [], pending: true });
    expect(tokens.set).not.toHaveBeenCalled();
    expect(native.finishTransaction).not.toHaveBeenCalled();

    native.currentEntitlementIOS.mockResolvedValue(paid);
    native.getPendingTransactionsIOS.mockResolvedValue([paid]);
    native.updates.forEach((onUpdate) => onUpdate(paid));
    expect(notify).toHaveBeenCalledOnce();
    expect(await syncEntitlementStatus({ billing, tokens })).toMatchObject({ owned: true });
    expect(native.finishTransaction).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(native.updates.size).toBe(0);
  });

  it('preserves the cached entitlement on query failure but clears a revoked entitlement', async () => {
    const billing = createStoreKitBilling(products);
    const tokens = { get: async () => paid.transactionId, set: vi.fn(), clear: vi.fn() };
    native.currentEntitlementIOS.mockRejectedValueOnce(new Error('offline'));
    expect(await syncEntitlementStatus({ billing, tokens })).toEqual({ owned: true, verifiedAbsent: false });
    expect(tokens.clear).not.toHaveBeenCalled();
    native.currentEntitlementIOS.mockResolvedValueOnce({ ...paid, revocationDateIOS: 123 });
    expect(await syncEntitlementStatus({ billing, tokens })).toEqual({ owned: false, verifiedAbsent: true });
    expect(tokens.clear).toHaveBeenCalledOnce();
  });

  it('syncs the App Store explicitly once for concurrent restore requests', async () => {
    const billing = createStoreKitBilling(products);
    native.currentEntitlementIOS.mockResolvedValue(paid);
    const tokens = { get: async () => null, set: vi.fn(), clear: vi.fn() };
    await syncEntitlementStatus({ billing, tokens });
    expect(native.syncIOS).not.toHaveBeenCalled();

    await Promise.all([billing.syncForRestore!(), billing.syncForRestore!()]);
    expect(native.syncIOS).toHaveBeenCalledOnce();
    expect(await restoreRemoveAds({ billing, tokens })).toEqual({ status: 'owned' });
    expect(native.finishTransaction).not.toHaveBeenCalled();
  });
});
