// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdsProvider, useAds } from './AdsProvider';

const sdk = vi.hoisted(() => ({
  initialize: vi.fn(),
  gatherConsent: vi.fn(),
  getConsentInfo: vi.fn(),
  showPrivacyOptionsForm: vi.fn(),
  adsAllowed: true, enabled: true,
}));
vi.mock('./availability', () => ({ bannerEnabled: () => sdk.enabled }));
vi.mock('@/billing/BillingProvider', () => ({ useAdsAllowed: () => sdk.adsAllowed }));
vi.mock('react-native-google-mobile-ads', () => ({
  default: () => ({ initialize: sdk.initialize }),
  AdsConsent: sdk,
  AdsConsentPrivacyOptionsRequirementStatus: { REQUIRED: 'REQUIRED' },
}));

let value: ReturnType<typeof useAds>;
let root: Root;
function Probe() {
  const current = useAds();
  useEffect(() => { value = current; }, [current]);
  return null;
}

const canRequest = { canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' };
const cannotRequest = { ...canRequest, canRequestAds: false };

const render = () => act(async () => { root.render(createElement(AdsProvider, null, createElement(Probe))); });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sdk.adsAllowed = true;
  sdk.enabled = true;
  sdk.initialize.mockResolvedValue([]);
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('UMP and native AdMob initialization', () => {
  it('stays offline even when consent would be available during suspension', async () => {
    sdk.enabled = false;
    await render();
    await value.showPrivacyOptions();
    expect(value.canRequestAds).toBe(false);
    expect(sdk.gatherConsent).not.toHaveBeenCalled();
    expect(sdk.showPrivacyOptionsForm).not.toHaveBeenCalled();
    expect(sdk.initialize).not.toHaveBeenCalled();
  });

  it('does not request an ad until the SDK is ready even if UMP already permits requests', async () => {
    let finishInit: () => void = () => { throw new Error('SDK not called'); };
    sdk.initialize.mockImplementation(() => new Promise<void>((resolve) => { finishInit = resolve; }));
    sdk.gatherConsent.mockResolvedValue(canRequest);
    await render();
    expect(value).toMatchObject({ canRequestAds: false, privacyOptionsRequired: true });
    expect(sdk.initialize).toHaveBeenCalledOnce();
    await act(async () => { finishInit(); });
    expect(value.canRequestAds).toBe(true);
  });

  it('fails closed after an unavailable consent form unless UMP has a prior permitting decision', async () => {
    sdk.gatherConsent.mockRejectedValue(new Error('form offline'));
    sdk.getConsentInfo.mockResolvedValue(cannotRequest);
    await render();
    expect(value.canRequestAds).toBe(false);
    expect(sdk.initialize).not.toHaveBeenCalled();
    sdk.showPrivacyOptionsForm.mockResolvedValue(canRequest);
    await act(async () => value.showPrivacyOptions());
    expect(sdk.initialize).toHaveBeenCalledOnce();
    expect(value.canRequestAds).toBe(true);
  });

  it('does not gather consent or initialize ads while an ad-free entitlement is active', async () => {
    sdk.adsAllowed = false;
    await render();
    expect(value.canRequestAds).toBe(false);
    expect(sdk.gatherConsent).not.toHaveBeenCalled();
    expect(sdk.initialize).not.toHaveBeenCalled();
  });
});
