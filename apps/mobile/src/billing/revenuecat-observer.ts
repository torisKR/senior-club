import { Platform } from 'react-native';

import { withRevenueCat } from './revenuecat';

/** Play Billing and StoreKit finish their own transactions. RevenueCat only observes. */
export async function initializeRevenueCatObserver(): Promise<void> {
  await withRevenueCat(async () => undefined);
}

/** RevenueCat records a StoreKit 2 purchase before the app finishes it. */
export async function recordRevenueCatIOSPurchase(productId: string): Promise<void> {
  if (Platform.OS !== 'ios') return;
  await withRevenueCat(async (sdk) => { if (sdk) await sdk.recordPurchase(productId); });
}

/** Only invoked after a purchase or a user-initiated restore, never on every launch. */
export async function syncRevenueCatPurchase(): Promise<void> {
  await withRevenueCat(async (sdk) => {
    if (!sdk) return;
    if (Platform.OS === 'ios') await sdk.syncPurchasesForResult();
    else await sdk.syncPurchases();
  });
}
