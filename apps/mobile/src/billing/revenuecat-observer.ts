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

/** Purchase, explicit restore, or retry of a previously unsuccessful sync. */
export async function syncRevenueCatPurchase(): Promise<void> {
  await withRevenueCat(async (sdk) => {
    // No observer is configured for this build. Only transport failures need retries.
    if (!sdk) return;
    // Android syncPurchases() returns before the network result. Keep the retry flag until confirmation.
    await sdk.syncPurchasesForResult();
  });
}
