import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  platform: { OS: 'android' },
  answers: [] as number[],
  config: { eea: false, testLab: false, mac: false, appKey: 'fixture-app', banner: 'qa-banner' },
  init: vi.fn(async (_: unknown, cb: { onInitSuccess(): void }) => cb.onInitSuccess()),
  meta: vi.fn(), coppa: vi.fn(), ccpa: vi.fn(), gdpr: vi.fn(), att: vi.fn(), prompt: vi.fn(),
}));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => ({ config: () => mock.config }) }));
vi.mock('react-native', () => ({
  Platform: mock.platform,
  Alert: { alert: (_: string, __: string, buttons: { onPress(): void }[]) => buttons[mock.answers.shift()!].onPress() },
}));
vi.mock('unity-levelplay-mediation', () => ({
  LevelPlay: { setMetaData: mock.meta, init: mock.init },
  LevelPlayInitRequest: { builder: () => ({ build: () => ({}) }) },
  LevelPlayPrivacySettings: { setCOPPA: mock.coppa, setGDPRConsent: mock.gdpr, setCCPA: mock.ccpa },
  ATTStatus: { NotDetermined: 0, Authorized: 3 },
  ATTrackingManager: { getTrackingAuthorizationStatus: mock.att, requestTrackingAuthorization: mock.prompt },
}));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal('__DEV__', false);
  mock.platform.OS = 'android';
  mock.config.testLab = false; mock.config.eea = false;
  mock.answers = [];
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['ios','android'])('no age, tracking or personalization on %s',async os=>{
  mock.platform.OS=os;
  const {startAds}=await import('./levelplay');
  expect(await startAds(()=>true)).toBe(true);
  for (const k of ['is_deviceid_optout','is_child_directed','UnityAds_coppa']) expect(mock.meta).toHaveBeenCalledWith(k,['true']);
  if (os==='android') expect(mock.meta).toHaveBeenCalledWith('Google_Family_Self_Certified_SDKS',['true']);
  expect(mock.gdpr).toHaveBeenCalledWith(false);
  expect(mock.coppa).toHaveBeenCalledWith(true);
  expect(mock.ccpa).toHaveBeenCalledWith(true);
  expect(mock.prompt).not.toHaveBeenCalled();
  expect(mock.att).not.toHaveBeenCalled();
  expect(mock.init).toHaveBeenCalledOnce();
});
it('blocks Test Lab before asking',async()=>{
  mock.config.testLab=true;
  expect(await (await import('./levelplay')).startAds(()=>true)).toBe(false);
  expect(mock.init).not.toHaveBeenCalled();
});
it('honors a regional refusal, a new choice and withdrawal',async()=>{
  mock.config.eea=true;
  mock.answers=[0,1,0];
  const {startAds}=await import('./levelplay');
  expect(await startAds(()=>true)).toBe(false);
  expect(mock.init).not.toHaveBeenCalled();
  expect(await startAds(()=>true,true)).toBe(true);
  expect(await startAds(()=>true,true)).toBe(false);
  expect(await startAds(()=>true)).toBe(false);
  expect(mock.init).toHaveBeenCalledOnce();
});
it('does not initialize after a metadata failure',async()=>{
  mock.meta.mockRejectedValueOnce(new Error('privacy'));
  await expect((await import('./levelplay')).startAds(()=>true)).rejects.toThrow('privacy');
  expect(mock.init).not.toHaveBeenCalled();
});
