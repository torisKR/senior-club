import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetch } from 'expo/fetch';
import { AppAnalytics, consentKey, validEndpoint } from './controller';
import events from './events.json';
import { postScreen } from './sdk.android';

vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
const url = 'https://collector.example.test/v1/senior-club/events';
const routes = ['/home', '/clubs', '/events', '/chat', '/me', '/house', '/jegi', '/stones'];
const response = (status: number) => ({ status } as Awaited<ReturnType<typeof fetch>>);
function setup(endpoint = url) {
  const data = new Map([['senior-club:analytics-consent:v1', 'granted']]);
  const store = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn((key: string) => { data.delete(key); }),
  };
  const create = () => new AppAnalytics(endpoint, postScreen, store);
  return { create, client: create(), store, data };
}
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

describe('Android screen measurement', () => {
  it('rejects invalid configuration and cannot grant consent when unavailable', () => {
    expect(validEndpoint(undefined)).toBe(false);
    for (const bad of ['', ' '+url, url+'\n', url+'/', url+'?', url+'#', url.replace('https:', 'http:'),
      url.replace('senior-club','other'), ...['a', 'host:443', 'a.test:443', 'a.test:8888', 'A.test',
        'user@a.test', '127.0.0.1', '0x7f.0x1', '[::1]', '-a.test', 'a-.test', 'a..test',
        'a.test.', 'a_b.test', 'a%20.test', 'a.test/path', 'a'.repeat(64)+'.test'].map(host => url.replace('collector.example.test', host))]) {
      const { client, store } = setup(bad);
      expect(client.available, bad).toBe(false);
      client.choose(true); client.view('/home');
      expect(store.setItem).not.toHaveBeenCalled();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('serializes only eight app screens through the Android transport', async () => {
    vi.mocked(fetch).mockResolvedValue(response(202));
    const { client, create } = setup();
    client.view('/home');
    expect(fetch).not.toHaveBeenCalled();
    client.choose(true);
    const restored = create();
    for (const route of routes) {
      restored.view(route + '?id=secret#text'); restored.view(route);
    }
    for (const route of ['/', '/index', '/login', '/home/secret', '/event/secret', 'constructor']) restored.view(route);
    expect(fetch).toHaveBeenCalledTimes(8);
    expect(events).toHaveLength(8);
    events.forEach((event, index) => {
      const [target, options] = vi.mocked(fetch).mock.calls[index];
      expect(target).toBe(url);
      expect(options).toEqual({
        method: 'POST', redirect: 'error', credentials: 'omit', signal: expect.any(AbortSignal),
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'SeniorClub' }, body: JSON.stringify(event),
      });
      expect(new TextEncoder().encode(String(options?.body)).byteLength).toBeLessThanOrEqual(512);
    });
    await expect(postScreen(url, '{}', new AbortController().signal)).resolves.toBe(true);
  });

  it('stops on storage failure and clears stale grants on a failed withdrawal', () => {
    const { client, store, create, data } = setup();
    data.set(consentKey, 'granted');
    store.getItem.mockImplementationOnce(() => { throw Error(); });
    create().view('/home');
    data.clear();
    store.setItem.mockImplementationOnce(() => {});
    expect(client.choose(true)).toBe(false);
    client.view('/home');
    expect(fetch).not.toHaveBeenCalled();
    client.choose(true); client.view('/home');
    store.setItem.mockImplementationOnce(() => { throw Error(); });
    expect(client.choose(false)).toBe(false);
    client.view('/me'); create().view('/home');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(data.has(consentKey)).toBe(false);
  });

  it('aborts in flight immediately and isolates late responses from a new opt-in', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    vi.mocked(fetch).mockImplementation(() => new Promise((resolve) => {
      finish = () => resolve(response(202));
    }));
    const { client } = setup();
    client.choose(true); client.view('/home'); client.view('/me');
    const late = finish;
    const signals = () => vi.mocked(fetch).mock.calls.map(([, options]) => options?.signal?.aborted);
    client.choose(false); client.view('/home');
    expect(signals()).toEqual([true, true]);
    client.choose(true); client.view('/me'); late();
    await vi.advanceTimersByTimeAsync(3999);
    expect(signals()).toEqual([true, true, false]);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals()).toEqual([true, true, true]);
    client.view('/me');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('drops errors and non-202 without retrying or blocking new visits', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(Error()).mockResolvedValue(response(200));
    const { client } = setup();
    client.choose(true); client.view('/home'); client.view('/home');
    client.leaveForeground(); client.view('/home');
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(postScreen(url, '{}', new AbortController().signal)).resolves.toBe(false);
  });
});
