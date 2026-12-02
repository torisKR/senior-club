import type { PaidEvent } from 'react-native-google-mobile-ads';
import type Purchases from 'react-native-purchases';

// AdMob events → RevenueCat Toris App (d21f4d17) Ads charts. Goes through the
// billing helper (Android, not Expo Go, configures on first use) and is loaded
// lazily so ad UI never imports the native SDK up front. Analytics never
// interrupt the ad or the village.
type Tracker = (typeof Purchases)['adTracker'];
type Format = 'banner';

let billing: Promise<typeof import('@/billing/revenuecat')> | null = null;

async function send(track: (adTracker: Tracker) => Promise<void>): Promise<void> {
  try {
    // One shared load: every event waits on the same import.
    billing ??= import('@/billing/revenuecat');
    const { withRevenueCat } = await billing;
    await withRevenueCat(async (sdk) => {
      if (sdk) await track(sdk.adTracker);
    });
  } catch {
    // Ad analytics must never reach the ad or app flow.
  }
}

export type AdSession = {
  readonly format: Format;
  readonly placement: string;
  readonly adUnitId: string;
  readonly impressionId: string;
  displayed: boolean;
  opened: boolean;
  paid: boolean;
};

let sequence = 0;

/** One session per successful load; later events reuse its impression ID. */
export function adLoaded(format: Format, placement: string, adUnitId: string): AdSession {
  const session: AdSession = {
    format,
    placement,
    adUnitId,
    impressionId: `${Date.now()}-${sequence++}`,
    displayed: false,
    opened: false,
    paid: false,
  };
  void send((t) => t.trackAdLoaded(common(session)));
  return session;
}

export function adDisplayed(session: AdSession | null): void {
  if (!session || session.displayed) return;
  session.displayed = true;
  void send((t) => t.trackAdDisplayed(common(session)));
}

export function adOpened(session: AdSession | null): void {
  if (!session || session.opened) return;
  session.opened = true;
  void send((t) => t.trackAdOpened(common(session)));
}

const precisions = ['unknown', 'estimated', 'publisher_defined', 'exact'];

/** react-native-google-mobile-ads reports `value` in currency units, not micros. */
export function adPaid(session: AdSession | null, event: PaidEvent | undefined): void {
  if (!session || session.paid || !event) return;
  if (!Number.isFinite(event.value) || event.value < 0 || !/^[A-Z]{3}$/.test(event.currency)) return;
  session.paid = true;
  void send((t) =>
    t.trackAdRevenue({
      ...common(session),
      revenueMicros: Math.round(event.value * 1_000_000),
      currency: event.currency,
      precision: precisions[event.precision] ?? 'unknown',
    }),
  );
}

const errorCodes: Record<string, number> = {
  'internal-error': 0,
  'invalid-request': 1,
  'network-error': 2,
  'no-fill': 3,
};

export function adFailedToLoad(format: Format, placement: string, adUnitId: string, error: unknown): void {
  const code = String((error as { code?: unknown } | null)?.code ?? '').split('/').pop() ?? '';
  void send((t) =>
    t.trackAdFailedToLoad({
      mediatorName: 'AdMob',
      adFormat: format,
      placement,
      adUnitId,
      mediatorErrorCode: errorCodes[code] ?? null,
    }),
  );
}

function common(session: AdSession) {
  return {
    mediatorName: 'AdMob',
    adFormat: session.format,
    placement: session.placement,
    adUnitId: session.adUnitId,
    impressionId: session.impressionId,
  };
}
