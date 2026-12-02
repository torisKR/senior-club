import { beforeEach, expect, test, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  tracker: {
    trackAdLoaded: vi.fn(async () => undefined),
    trackAdDisplayed: vi.fn(async () => undefined),
    trackAdOpened: vi.fn(async () => undefined),
    trackAdRevenue: vi.fn(async () => undefined),
    trackAdFailedToLoad: vi.fn(async () => undefined),
  },
  sdkAvailable: true,
}));

vi.mock('@/billing/revenuecat', () => ({
  withRevenueCat: async (action: (sdk: unknown) => Promise<unknown>) =>
    action(mock.sdkAvailable ? { adTracker: mock.tracker } : null),
}));

import { adDisplayed, adFailedToLoad, adLoaded, adOpened, adPaid } from './revenuecat-ads';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  mock.sdkAvailable = true;
});

test('one impression reports loaded, displayed, opened and revenue once with one id', async () => {
  const session = adLoaded('banner', 'home_banner', 'unit-1');
  adDisplayed(session);
  adDisplayed(session);
  adOpened(session);
  adPaid(session, { value: 0.0012346, precision: 1, currency: 'USD' });
  adPaid(session, { value: 1, precision: 3, currency: 'USD' });
  await flush();

  expect(mock.tracker.trackAdLoaded).toHaveBeenCalledTimes(1);
  expect(mock.tracker.trackAdDisplayed).toHaveBeenCalledTimes(1);
  expect(mock.tracker.trackAdOpened).toHaveBeenCalledTimes(1);
  expect(mock.tracker.trackAdRevenue).toHaveBeenCalledWith({
    mediatorName: 'AdMob',
    adFormat: 'banner',
    placement: 'home_banner',
    adUnitId: 'unit-1',
    impressionId: session.impressionId,
    revenueMicros: 1235, // currency units -> micros, exactly once
    currency: 'USD',
    precision: 'estimated',
  });
});

test('a failed load reports the AdMob error code', async () => {
  adFailedToLoad('banner', 'home_banner', 'unit-2', { code: 'googleMobileAds/no-fill' });
  await flush();
  expect(mock.tracker.trackAdFailedToLoad).toHaveBeenCalledWith({
    mediatorName: 'AdMob',
    adFormat: 'banner',
    placement: 'home_banner',
    adUnitId: 'unit-2',
    mediatorErrorCode: 3,
  });
});

test('nothing is sent where RevenueCat is unavailable', async () => {
  mock.sdkAvailable = false;
  adDisplayed(adLoaded('banner', 'home_banner', 'unit-1'));
  await flush();
  expect(mock.tracker.trackAdLoaded).not.toHaveBeenCalled();
});

test('a failing SDK never reaches the ad flow', async () => {
  mock.tracker.trackAdLoaded.mockRejectedValueOnce(new Error('native unavailable'));
  expect(() => adLoaded('banner', 'home_banner', 'unit-1')).not.toThrow();
  await flush();
});
