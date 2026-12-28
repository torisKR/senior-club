// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AnalyticsProvider, useAnalyticsConsent } from './analytics-provider';
import { consentKey } from './controller';

const device = vi.hoisted(() => ({
  os: 'android', path: '/home', state: 'active', remove: vi.fn(),
  change: (_state: string) => {}, fetch: vi.fn(),
}));
vi.mock('expo-router', () => ({ usePathname: () => device.path }));
vi.mock('react-native', () => ({
  Platform: { get OS() { return device.os; } },
  AppState: {
    get currentState() { return device.state; },
    addEventListener: (_event: string, change: (state: string) => void) => {
      device.change = state => { device.state = state; change(state); };
      return { remove: device.remove };
    },
  },
}));
vi.mock('./sdk', () => import('./sdk.android'));
vi.mock('expo/fetch', () => ({ fetch: device.fetch }));

let root: Root;
let settings: ReturnType<typeof useAnalyticsConsent>;
function Probe() {
  const value = useAnalyticsConsent();
  useLayoutEffect(() => { settings = value; }, [value]);
  return null;
}
const render = () => act(async () => root.render(createElement(AnalyticsProvider, null, createElement(Probe))));
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('EXPO_PUBLIC_ANALYTICS_URL', 'https://collector.example.test/v1/senior-club/events');
  localStorage.clear();
  device.state = 'active';
  device.path = '/home';
  device.os = 'android';
  device.fetch.mockImplementation(() => new Promise(() => {}));
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('counts only foreground views, cancels pending requests and stops on withdrawal', async () => {
  await render();
  expect(device.fetch).not.toHaveBeenCalled();
  await act(async () => settings.choose(true));
  expect(localStorage.getItem(consentKey)).toBe('granted');
  await render();
  device.change('active');
  expect(device.fetch).toHaveBeenCalledTimes(1);
  device.change('background');
  device.path = '/stones';
  await render();
  expect(device.fetch).toHaveBeenCalledTimes(1);
  device.change('active');
  device.change('active');
  expect(device.fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(device.fetch.mock.calls[1][1].body).params.screen_name).toBe('stones');
  await act(async () => settings.choose(false));
  expect(device.fetch.mock.calls.every(([, init]) => init.signal.aborted)).toBe(true);
  expect(localStorage.getItem(consentKey)).toBe('denied');
  device.change('background'); device.change('active');
  expect(device.fetch).toHaveBeenCalledTimes(2);
});

it.each(['ios', 'web', 'unconfigured'])('keeps %s inactive even with a stored grant', async os => {
  if (os === 'unconfigured') vi.stubEnv('EXPO_PUBLIC_ANALYTICS_URL', undefined);
  else device.os = os;
  localStorage.setItem(consentKey, 'granted');
  await render();
  expect(settings.available).toBe(false);
  expect(settings.choice).toBe('unknown');
  expect(device.fetch).not.toHaveBeenCalled();
});
