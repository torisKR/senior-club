import { describe, expect, it } from 'vitest';

import { validateIOSRelease } from '../../scripts/ios-release-environment.cjs';

const fixtures = {
  SENIOR_CLUB_IOS_BUNDLE_ID: 'kr.fixture.seniorclub',
  EXPO_PUBLIC_ADMOB_IOS_APP_ID: 'ca-app-pub-1234567890123456~1234567890',
  EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: 'ca-app-pub-1234567890123456/1234567890',
  EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_FixtureKey',
  EXPO_PUBLIC_IOS_IAP_REMOVE_ADS: 'fixture.ios.removeads',
  EXPO_PUBLIC_IOS_IAP_NACRE_PUTTER: 'fixture.ios.nacre',
  EXPO_PUBLIC_IOS_IAP_CELADON_STONES: 'fixture.ios.celadon',
  EXPO_PUBLIC_IOS_IAP_PLUM_TILES: 'fixture.ios.plum',
};

describe('iOS release configuration', () => {
  it('validates a full independent iOS fixture', () => {
    expect(validateIOSRelease(fixtures)).toEqual({
      bundleId: fixtures.SENIOR_CLUB_IOS_BUNDLE_ID,
      appId: fixtures.EXPO_PUBLIC_ADMOB_IOS_APP_ID,
    });
  });

  it.each(Object.keys(fixtures))('refuses a release while %s is absent', (key) => {
    expect(() => validateIOSRelease({ ...fixtures, [key]: undefined })).toThrow(key);
  });

  it.each([
    { SENIOR_CLUB_IOS_BUNDLE_ID: 'com.example.seniorclub.dev' },
    { EXPO_PUBLIC_ADMOB_IOS_APP_ID: 'ca-app-pub-3004906966180197~9575830978' },
    { EXPO_PUBLIC_ADMOB_IOS_APP_ID: 'ca-app-pub-3940256099942544~1458002511' },
    { EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: 'ca-app-pub-3940256099942544/2934735716' },
    { EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: 'ca-app-pub-3004906966180197/2894786837' },
    { EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID: fixtures.EXPO_PUBLIC_ADMOB_IOS_BANNER_ID },
    { EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'goog_FixtureKey' },
    { EXPO_PUBLIC_IOS_IAP_NACRE_PUTTER: fixtures.EXPO_PUBLIC_IOS_IAP_REMOVE_ADS },
  ])('refuses unsafe or inconsistent production settings %j', (overrides) => {
    expect(() => validateIOSRelease({ ...fixtures, ...overrides })).toThrow();
  });
});
