import { Platform } from 'react-native';
import { adConfig } from './levelplay';

/** Only an explicitly opted-in production build can offer ad removal or ask for consent. */
export function bannerEnabled(): boolean {
  if (process.env.EXPO_PUBLIC_SENIOR_BANNERS !== 'enabled' ||
      process.env.EXPO_PUBLIC_APP_ENV !== 'production' || __DEV__) return false;
  return (Platform.OS === 'ios' || Platform.OS === 'android') && !!adConfig().banner;
}
