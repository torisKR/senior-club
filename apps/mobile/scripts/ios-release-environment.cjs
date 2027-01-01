// Public IDs only. Secrets and signing are managed outside this file.
const IOS_DEVELOPMENT_BUNDLE_ID = 'com.example.seniorclub.dev';

const productKeys = [
  'EXPO_PUBLIC_IOS_IAP_REMOVE_ADS',
  'EXPO_PUBLIC_IOS_IAP_NACRE_PUTTER',
  'EXPO_PUBLIC_IOS_IAP_CELADON_STONES',
  'EXPO_PUBLIC_IOS_IAP_PLUM_TILES',
];
const publicIOSKeys = [
  'SENIOR_CLUB_IOS_BUNDLE_ID',
  'EXPO_PUBLIC_REVENUECAT_IOS_KEY',
  ...productKeys,
];

function validateIOSRelease(env) {
  const get = (key) => env[key]?.trim() ?? '';
  const requireMatch = (key, regex) => {
    const value = get(key);
    if (!regex.test(value)) throw new Error(`Missing/invalid iOS release setting: ${key}`);
    if (value !== env[key]) throw new Error(`Unexpected surrounding whitespace in iOS release setting: ${key}`);
    return value;
  };

  const bundleId = requireMatch('SENIOR_CLUB_IOS_BUNDLE_ID', /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/);
  if (/(^|\.)example(\.|$)|\.(dev|debug|placeholder|test)$/i.test(bundleId)) {
    throw new Error('SENIOR_CLUB_IOS_BUNDLE_ID must be the registered Apple Bundle ID, not a development identifier');
  }
  requireMatch('EXPO_PUBLIC_REVENUECAT_IOS_KEY', /^appl_[A-Za-z0-9]+$/);
  const productIds = productKeys.map((key) => requireMatch(key, /^[A-Za-z0-9._-]{1,100}$/));
  if (new Set(productIds).size !== productIds.length) throw new Error('iOS product IDs must be distinct');
  return { bundleId };
}

module.exports = { IOS_DEVELOPMENT_BUNDLE_ID, publicIOSKeys, validateIOSRelease };
