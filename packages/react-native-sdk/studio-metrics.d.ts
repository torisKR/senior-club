export interface StudioMetricsOptions {
  slug: string;
  platform: 'android' | 'ios';
  version: string;
  build: string;
  production: boolean;
  consent: 2;
  adult: boolean;
  permitted: boolean;
  generation: number;
  isCurrent(generation: number): boolean;
  serverAllows(slug: string, platform: 'android' | 'ios', version: string, build: string): boolean;
  randomUUID(): string;
  post(path: string, body: string, signal: AbortSignal): Promise<number>;
  placements?: Readonly<Record<string, string>>;
  currencies?: readonly string[];
}

type Event = 'app_opened' | 'app_returned' | 'onboarding_started' | 'onboarding_completed'
  | 'core_started' | 'core_completed' | 'app_error' | 'store_opened' | 'checkout_started'
  | 'checkout_cancelled' | 'checkout_completed' | 'checkout_failed' | 'restore_started'
  | 'restore_completed' | 'restore_failed';
interface Ad {
  format: 'banner' | 'interstitial' | 'rewarded' | 'rewarded_interstitial' | 'native' | 'app_open';
  placement: string;
  network: 'admob' | 'other';
}
interface Paid extends Ad {
  revenue_micros: number;
  currency: string;
  precision: 'precise' | 'estimated' | 'publisher_provided' | 'unknown';
}
export interface StudioMetrics {
  capture(event: Event): void;
  capture(event: 'ad_requested' | 'ad_impression' | 'ad_failed' | 'ad_rewarded', ad: Ad, current?: () => boolean): void;
  capture(event: 'ad_paid', ad: Paid, current?: () => boolean): void;
  cancel(): void;
  revoke(): void;
}
export function createStudioMetrics(options: StudioMetricsOptions): StudioMetrics;
