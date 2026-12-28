import { Platform } from 'react-native';
import { resolveAndroidBannerId, resolveIOSBannerId } from './config';

/** Only an explicitly opted-in production build can offer ad removal or start UMP. */
export function bannerEnabled(): boolean {
  if (process.env.EXPO_PUBLIC_SENIOR_BANNERS !== 'enabled' ||
      process.env.EXPO_PUBLIC_APP_ENV !== 'production' || __DEV__) return false;
  if (Platform.OS === 'ios') return !!resolveIOSBannerId({
    configuredId: process.env.EXPO_PUBLIC_ADMOB_IOS_BANNER_ID, isDevelopment: false,
  });
  if (Platform.OS !== 'android') return false;
  const id = resolveAndroidBannerId({
    configuredId: process.env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID, isDevelopment: false,
  });
  return !!id && !id.startsWith('ca-app-pub-3940256099942544');
}
