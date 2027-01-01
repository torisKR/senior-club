import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  platform: { OS: 'android' },
  answers: [] as number[],
  config: { testLab: false, mac: false, appKey: 'fixture-app', banner: 'qa-banner' },
  init: vi.fn(async (_: unknown, cb: { onInitSuccess(): void }) => cb.onInitSuccess()),
  gdpr: vi.fn(), att: vi.fn(), prompt: vi.fn(),
}));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => ({ config: () => mock.config }) }));
vi.mock('react-native', () => ({
  Platform: mock.platform,
  Alert: { alert: (_: string, __: string, buttons: { onPress(): void }[]) => buttons[mock.answers.shift()!].onPress() },
}));
vi.mock('unity-levelplay-mediation', () => ({
  LevelPlay: { init: mock.init },
  LevelPlayInitRequest: { builder: () => ({ build: () => ({}) }) },
  LevelPlayPrivacySettings: { setCOPPA: vi.fn(), setGDPRConsent: mock.gdpr, setCCPA: vi.fn() },
  ATTStatus: { NotDetermined: 0, Authorized: 3 },
  ATTrackingManager: { getTrackingAuthorizationStatus: mock.att, requestTrackingAuthorization: mock.prompt },
}));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal('__DEV__', false);
  mock.platform.OS = 'android';
  mock.config.testLab = false;
  mock.answers = [];
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each([[0], [1, 0]])('blocks skipped age or declined consent (%i)', async (...answers) => {
  mock.answers = answers;
  const { startAds } = await import('./levelplay');
  expect(await startAds(() => true)).toBe(false);
  expect(mock.init).not.toHaveBeenCalled();
});
it('blocks Test Lab before asking', async () => {
  mock.config.testLab = true;
  const { startAds } = await import('./levelplay');
  expect(await startAds(() => true)).toBe(false);
  expect(mock.init).not.toHaveBeenCalled();
});
it('does not initialize when ATT is denied', async () => {
  mock.platform.OS = 'ios';
  mock.answers = [1, 1];
  mock.att.mockResolvedValue(0);
  mock.prompt.mockResolvedValue(2);
  const { startAds } = await import('./levelplay');
  expect(await startAds(() => true)).toBe(false);
  expect(mock.init).not.toHaveBeenCalled();
});
it('initializes once and honors withdrawal through subsequent visits', async () => {
  mock.answers = [1, 1, 1, 0];
  const { startAds } = await import('./levelplay');
  expect(await startAds(() => true)).toBe(true);
  expect(await startAds(() => true)).toBe(true);
  expect(await startAds(() => true, true)).toBe(false);
  expect(await startAds(() => true)).toBe(false);
  expect(mock.gdpr).toHaveBeenLastCalledWith(false);
  expect(mock.init).toHaveBeenCalledOnce();
});
