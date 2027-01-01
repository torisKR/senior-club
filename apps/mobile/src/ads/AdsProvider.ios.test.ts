// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdsProvider, useAds } from './AdsProvider';

const sdk = vi.hoisted(() => ({
  startAds: vi.fn(),
  visible: true, cosmeticFree: true,
  adsAllowed: true, enabled: true,
}));
vi.mock('./availability', () => ({ bannerEnabled: () => sdk.enabled }));
vi.mock('@/billing/BillingProvider', () => ({ useAdsAllowed: () => sdk.adsAllowed }));
vi.mock('@/billing/CosmeticBillingProvider', () => ({ useCosmeticBilling: () => ({ verifiedAbsent: sdk.cosmeticFree }) }));
vi.mock('./levelplay', () => ({ startAds: sdk.startAds }));

let value: ReturnType<typeof useAds>;
let root: Root;
function Probe() {
  const current = useAds();
  useEffect(() => current.setVisible(sdk.visible), [current.setVisible]);
  useEffect(() => { value = current; }, [current]);
  return null;
}

const render = () => act(async () => { root.render(createElement(AdsProvider, null, createElement(Probe))); });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sdk.adsAllowed = true;
  sdk.enabled = true;
  sdk.startAds.mockResolvedValue(true);
  sdk.visible = sdk.cosmeticFree = true;
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('LevelPlay start', () => {
  it('stays offline while banners are off', async () => {
    sdk.enabled = false;
    await render();
    await value.showPrivacyOptions();
    expect(value.canRequestAds).toBe(false);
    expect(sdk.startAds).not.toHaveBeenCalled();
  });

  it('does not request an ad until the SDK is ready, and offers the privacy choice', async () => {
    let finish: (ok: boolean) => void = () => { throw new Error('SDK not called'); };
    sdk.startAds.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    await render();
    expect(value).toMatchObject({ canRequestAds: false, privacyOptionsRequired: true });
    await act(async () => { finish(true); });
    expect(value.canRequestAds).toBe(true);
    sdk.startAds.mockResolvedValue(false);
    await act(async () => value.showPrivacyOptions());
    expect(value.canRequestAds).toBe(false);
  });

  it.each(['visible', 'cosmeticFree'] as const)('does not initialize without %s', async key => {
    sdk[key] = false;
    await render();
    expect(sdk.startAds).not.toHaveBeenCalled();
  });

  it('fails closed when the SDK does not start', async () => {
    sdk.startAds.mockResolvedValue(false);
    await render();
    expect(value.canRequestAds).toBe(false);
  });

  it('does not start ads while an ad-free entitlement is active', async () => {
    sdk.adsAllowed = false;
    await render();
    expect(value.canRequestAds).toBe(false);
    expect(sdk.startAds).not.toHaveBeenCalled();
  });
});
