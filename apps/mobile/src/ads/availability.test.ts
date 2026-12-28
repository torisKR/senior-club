import { afterEach, expect, it, vi } from 'vitest';
import { bannerEnabled } from './availability';
import { GOOGLE_ANDROID_TEST_BANNER_ID } from './ids';
const platform = vi.hoisted(() => ({ OS: 'android' }));
vi.mock('react-native', () => ({ Platform: platform }));
afterEach(() => { platform.OS = 'android'; vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('keeps iOS off until it has its own explicit unit', () => {
  platform.OS = 'ios';
  vi.stubGlobal('__DEV__', false);
  vi.stubEnv('EXPO_PUBLIC_APP_ENV', 'production');
  vi.stubEnv('EXPO_PUBLIC_SENIOR_BANNERS', 'enabled');
  const android = 'ca-app-pub-1111111111111111/2222222222';
  vi.stubEnv('EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID', android);
  vi.stubEnv('EXPO_PUBLIC_ADMOB_IOS_BANNER_ID', android);
  expect(bannerEnabled()).toBe(false);
  vi.stubEnv('EXPO_PUBLIC_ADMOB_IOS_BANNER_ID', 'ca-app-pub-1111111111111111/3333333333');
  expect(bannerEnabled()).toBe(true);
});

it('requires a deliberate restart, production build and matching banner configuration', () => {
  vi.stubGlobal('__DEV__', false);
  vi.stubEnv('EXPO_PUBLIC_APP_ENV', 'production');
  vi.stubEnv('EXPO_PUBLIC_SENIOR_BANNERS', '');
  vi.stubEnv('EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID', 'ca-app-pub-1111111111111111/2222222222');
  expect(bannerEnabled()).toBe(false);
  vi.stubEnv('EXPO_PUBLIC_SENIOR_BANNERS', 'enabled');
  expect(bannerEnabled()).toBe(true);
  vi.stubGlobal('__DEV__', true);
  expect(bannerEnabled()).toBe(false);
  vi.stubGlobal('__DEV__', false);
  vi.stubEnv('EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID', GOOGLE_ANDROID_TEST_BANNER_ID);
  expect(bannerEnabled()).toBe(false);
  vi.stubEnv('EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID', '');
  expect(bannerEnabled()).toBe(false);
});
