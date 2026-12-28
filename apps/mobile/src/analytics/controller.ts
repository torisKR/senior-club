export const consentKey = 'senior-club:android-cloudflare-consent:v1';
export type Choice = 'unknown' | 'denied' | 'granted';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type PostScreen = (url: string, body: string, signal: AbortSignal) => Promise<boolean>;

const screens = new Map([
  ['/home', 'home'], ['/clubs', 'park_golf'], ['/events', 'alkkagi'], ['/chat', 'sacheonseong'],
  ['/me', 'master_hall'], ['/house', 'house'], ['/jegi', 'jegi'], ['/stones', 'stones'],
]);

// Validate the literal build value before any URL parser can normalize it.
export function validEndpoint(value?: string): value is string {
  const host = value?.match(/^https:\/\/([a-z0-9.-]{1,253})\/v1\/senior-club\/events$/)?.[1];
  if (!host || !/\.[a-z]{2,63}$/.test(host)) return false;
  return host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

// Keep a failed withdrawal effective across provider remounts in this process.
let blocked = false;

export class AppAnalytics {
  private readonly endpoint?: string;
  private lastScreen?: string;
  private readonly pending = new Set<AbortController>();
  choice: Choice = 'unknown';
  error = '';

  constructor(endpoint: string | undefined, private post: PostScreen, private store: Store) {
    if (!validEndpoint(endpoint)) return;
    this.endpoint = endpoint;
    try {
      const choice = store.getItem(consentKey);
      if (blocked) this.choice = 'denied';
      else if (choice === 'granted' || choice === 'denied') this.choice = choice;
    } catch {
      this.error = '설정을 읽지 못해 이용 분석을 껐습니다.';
    }
  }

  get available() { return !!this.endpoint; }

  choose(enabled: boolean): boolean {
    if (!this.available) return false;
    if (!enabled) this.stop();
    const next = enabled ? 'granted' : 'denied';
    try {
      this.store.setItem(consentKey, next);
      if (this.store.getItem(consentKey) !== next) throw Error();
      this.choice = next;
      blocked = false;
      this.error = '';
      return true;
    } catch {
      this.stop();
      blocked = true;
      try { this.store.removeItem(consentKey); } catch { /* The device may be read-only. */ }
      this.error = '설정을 저장하지 못해 이용 분석을 껐습니다. 앱을 다시 열면 이전 설정이 남을 수 있습니다.';
      return false;
    }
  }

  view(path: string) {
    if (blocked || !this.endpoint || this.choice !== 'granted') return;
    const name = screens.get(path.split(/[?#]/, 1)[0]);
    if (this.lastScreen === name) return;
    this.lastScreen = name;
    if (!name) return;
    // Every allowed name and the envelope are ASCII, so length equals UTF-8 bytes.
    const body = JSON.stringify({ event: 'screen_view', params: { screen_name: name } });
    if (body.length <= 512) void this.send(this.endpoint, body);
  }

  leaveForeground() { this.lastScreen = undefined; }

  private stop() {
    this.choice = 'denied';
    this.leaveForeground();
    this.cancel();
  }

  cancel() {
    for (const request of this.pending) request.abort();
    this.pending.clear();
  }

  private async send(url: string, body: string) {
    const request = new AbortController();
    this.pending.add(request);
    const timer = setTimeout(() => {
      this.pending.delete(request);
      request.abort();
    }, 4000);
    try {
      await this.post(url, body, request.signal);
    } catch {
      // Drop network errors and cancellations. Never retry a visit.
    } finally {
      clearTimeout(timer);
      this.pending.delete(request);
    }
  }
}
