import { afterEach, expect, it, vi } from 'vitest';
import { bannerEnabled } from './availability';
const platform = vi.hoisted(() => ({ OS: 'android' }));
const ads = vi.hoisted(() => ({ banner: '' }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('./levelplay', () => ({ adConfig: () => ({ banner: ads.banner }) }));
afterEach(() => { platform.OS = 'android'; ads.banner = ''; vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('requires a deliberate restart, production build and a banner unit in the build', () => {
  vi.stubGlobal('__DEV__', false);
  vi.stubEnv('EXPO_PUBLIC_APP_ENV', 'production');
  vi.stubEnv('EXPO_PUBLIC_SENIOR_BANNERS', '');
  ads.banner = 'unit-banner';
  expect(bannerEnabled()).toBe(false);
  vi.stubEnv('EXPO_PUBLIC_SENIOR_BANNERS', 'enabled');
  expect(bannerEnabled()).toBe(true);
  platform.OS = 'ios';
  expect(bannerEnabled()).toBe(true);
  vi.stubGlobal('__DEV__', true);
  expect(bannerEnabled()).toBe(false);
  vi.stubGlobal('__DEV__', false);
  ads.banner = '';
  expect(bannerEnabled()).toBe(false);
  platform.OS = 'web';
  ads.banner = 'unit-banner';
  expect(bannerEnabled()).toBe(false);
});
