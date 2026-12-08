import Constants from 'expo-constants';
import { Platform } from 'react-native';
import Purchases, { PURCHASES_ARE_COMPLETED_BY_TYPE, STOREKIT_VERSION } from 'react-native-purchases';

export const REVENUECAT_ANDROID_KEY = 'goog_nCiAtuVHUJhsiEPugAkfdaZyayY';

export type RevenueCatError = {
  code: 'unavailable' | 'retryable' | 'unknown';
  message: string;
};

let configured = false;
let configurePromise: Promise<void> | null = null;

export async function withRevenueCat<T>(
  action: (sdk: typeof Purchases | null) => Promise<T>
): Promise<T> {
  const configuredIOSKey = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY?.trim();
  const apiKey = Platform.OS === 'android' ? REVENUECAT_ANDROID_KEY :
    Platform.OS === 'ios' && /^appl_[A-Za-z0-9]+$/.test(configuredIOSKey ?? '') ? configuredIOSKey : undefined;
  if (!apiKey) return action(null);

  if ((Constants.executionEnvironment as string) === 'storeClient') {
    const error: RevenueCatError = {
      code: 'unavailable',
      message: 'In-app purchases are not supported in Expo Go. Please use a development build.',
    };
    throw error;
  }

  if (!configured) {
    if (!configurePromise) {
      configurePromise = (async () => {
        Purchases.configure({
          apiKey,
          purchasesAreCompletedBy: {
            type: PURCHASES_ARE_COMPLETED_BY_TYPE.MY_APP,
            storeKitVersion: STOREKIT_VERSION.STOREKIT_2,
          },
          ...(Platform.OS === 'ios' ? { automaticDeviceIdentifierCollectionEnabled: false } : {}),
        });
        configured = true;
      })().finally(() => {
        configurePromise = null;
      });
    }
    await configurePromise;
  }
  // With no app account, let RevenueCat use its device-cached identity. The
  // platform store remains the source of truth for non-consumable purchases.
  return action(Purchases);
}
