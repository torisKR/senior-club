'use strict';

const plain = new Set(['app_opened', 'app_returned', 'onboarding_started', 'onboarding_completed',
  'core_started', 'core_completed', 'app_error', 'store_opened', 'checkout_started',
  'checkout_cancelled', 'checkout_completed', 'checkout_failed', 'restore_started',
  'restore_completed', 'restore_failed']);
const ads = new Set(['ad_requested', 'ad_impression', 'ad_failed', 'ad_rewarded', 'ad_paid']);
const formats = new Set(['banner', 'interstitial', 'rewarded', 'rewarded_interstitial', 'native', 'app_open']);
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const uuid = value => matches(value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

function properties(event, input, { placements, currencies }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const count = Object.keys(input).length;
  if (plain.has(event)) return count === 0 ? {} : undefined;
  const { format, placement, network, revenue_micros, currency, precision } = input;
  if (!ads.has(event) || !formats.has(format) || !['admob', 'other'].includes(network) ||
      !matches(placement, /^[a-z][a-z0-9_]{0,47}$/) || !Object.hasOwn(placements ?? {}, placement) ||
      placements[placement] !== format || (event === 'ad_rewarded' && !format.startsWith('rewarded'))) return;
  const base = { format, placement, network };
  if (event !== 'ad_paid') return count === 3 ? base : undefined;
  if (count === 6 && Number.isSafeInteger(revenue_micros) && revenue_micros >= 0 &&
      matches(currency, /^[A-Z]{3}$/) && Array.isArray(currencies) && currencies.includes(currency) &&
      ['precise', 'estimated', 'publisher_provided', 'unknown'].includes(precision)) {
    return { ...base, revenue_micros, currency, precision };
  }
}

// One instance per explicit grant. No persisted queue or fallback transport.
function createStudioMetrics(options = {}) {
  const { slug, platform, version, build, generation, adult, consent, permitted, production,
    randomUUID, post, isCurrent, serverAllows } = options;
  const pending = new Set();
  let subject;
  let revoked = production !== true || adult !== true || permitted !== true || consent !== 2 ||
    !Number.isSafeInteger(generation) || generation < 0 || typeof post !== 'function' ||
    !matches(slug, /^[a-z0-9][a-z0-9-]{0,63}$/) || !['android', 'ios'].includes(platform) ||
    !matches(version, /^\d{1,5}\.\d{1,5}(?:\.\d{1,5})?$/) || !matches(build, /^[1-9]\d{0,9}$/);

  function cancel() {
    for (const request of pending) request.abort();
    pending.clear();
  }
  function revoke() {
    revoked = true;
    subject = undefined;
    cancel();
  }
  function allowed() {
    if (revoked) return false;
    try {
      if (isCurrent(generation) === true && serverAllows(slug, platform, version, build) === true) return true;
    } catch { /* Unavailable authority is a denial. */ }
    revoke();
    return false;
  }

  async function send(body, current) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!allowed() || current() !== true) return;
      const request = new AbortController();
      pending.add(request);
      let timer;
      try {
        const aborted = new Promise(resolve => {
          request.signal.onabort = () => resolve(null);
          timer = setTimeout(() => {
            resolve(408);
            request.abort();
          }, 4000);
        });
        const response = post('/v2/' + slug + '/' + platform + '/events', body, request.signal);
        const status = await Promise.race([response, aborted]).catch(error => error?.name === 'TimeoutError' ? 408 : null);
        if (!pending.has(request) || !Number.isInteger(status) ||
            !(status === 408 || status === 429 || (status >= 500 && status <= 599))) return;
      } finally {
        clearTimeout(timer);
        pending.delete(request);
      }
    }
  }

  function capture(event, input = {}, current = () => true) {
    try {
      if (!allowed() || pending.size >= 12 || current() !== true) return;
      const props = properties(event, input, options);
      if (!props) return;
      subject ??= randomUUID();
      const id = randomUUID();
      if (!uuid(subject) || !uuid(id) || id === subject) return revoke();
      // All serialized fields are restricted to ASCII.
      const body = JSON.stringify({ event, subject, uuid: id, at_ms: Date.now(), version, build,
        consent, environment: 'production', properties: props });
      if (body.length > 1024) return;
      const queued = new AbortController();
      pending.add(queued);
      void Promise.resolve().then(() => {
        if (pending.delete(queued)) return send(body, current);
      }).catch(() => {});
    } catch { /* Analytics must not interrupt the caller. */ }
  }
  return { capture, cancel, revoke };
}

module.exports = { createStudioMetrics };
