import { GOOGLE_ANDROID_TEST_BANNER_ID, GOOGLE_IOS_TEST_BANNER_ID, PRODUCTION_ADMOB_ANDROID_BANNER_ID } from './ids';

const ADMOB_AD_UNIT_ID = /^ca-app-pub-\d{16}\/\d{10}$/;

export type BannerIdOptions = {
  readonly configuredId: string | undefined;
  readonly isDevelopment: boolean;
};

/**
 * Development always uses Google's test inventory, even when a production ID
 * exists in the shell. That prevents a developer tap from becoming invalid
 * traffic. Release builds fail closed when the unit ID is absent or malformed.
 */
export function resolveAndroidBannerId({
  configuredId,
  isDevelopment,
}: BannerIdOptions): string | null {
  if (isDevelopment) return GOOGLE_ANDROID_TEST_BANNER_ID;

  const candidate = configuredId?.trim() || PRODUCTION_ADMOB_ANDROID_BANNER_ID;
  if (!ADMOB_AD_UNIT_ID.test(candidate)) {
    return null;
  }
  return candidate;
}

export function resolveIOSBannerId({ configuredId, isDevelopment }: BannerIdOptions): string | null {
  if (isDevelopment) return GOOGLE_IOS_TEST_BANNER_ID;
  const candidate = configuredId?.trim() ?? '';
  if (!ADMOB_AD_UNIT_ID.test(candidate) || candidate.startsWith('ca-app-pub-3940256099942544') ||
      candidate === PRODUCTION_ADMOB_ANDROID_BANNER_ID ||
      candidate === process.env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID?.trim()) return null;
  return candidate;
}
