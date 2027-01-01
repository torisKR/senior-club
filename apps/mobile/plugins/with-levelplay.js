const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withInfoPlist,
  withPodfile,
} = require('expo/config-plugins');
const SKADNETWORK_IDS = require('./with-levelplay-skadnetwork');

const VALUES = [
  ['LEVELPLAY_APP_KEY', 'app_key', 'TorisLevelPlayAppKey'],
  ['LEVELPLAY_BANNER_ID', 'banner_id', 'TorisLevelPlayBannerId'],
];
const GRADLE_DEPENDENCIES = [
  'com.unity3d.ads-mediation:unityads-adapter:5.17.0',
  'com.google.android.gms:play-services-ads-identifier:18.0.1',
  'com.google.android.gms:play-services-appset:16.0.2',
];
const ADAPTER_POD = "pod 'IronSourceUnityAdsAdapter', '5.14.0.0'";
const AD_ID = 'com.google.android.gms.permission.AD_ID';
const TRACKING_TEXT = '맞춤 광고를 보여 주는 데 기기의 광고 식별자를 사용합니다.';

function value(env, name) {
  const found = (env[name] || '').trim();
  if (found && !/^[A-Za-z0-9_-]{4,64}$/.test(found))
    throw new Error(`${name} has an unexpected form`);
  return found;
}

function addGradle(contents) {
  if (contents.includes(GRADLE_DEPENDENCIES[0])) return contents;
  return `${contents}\n// Unity LevelPlay (with-levelplay)\ndependencies {\n${GRADLE_DEPENDENCIES.map((d) => `    implementation '${d}'`).join('\n')}\n}\n`;
}

function addPod(contents) {
  if (contents.includes('IronSourceUnityAdsAdapter')) return contents;
  if (!/^\s*use_expo_modules!.*$/m.test(contents))
    throw new Error('Podfile has no use_expo_modules!');
  return contents.replace(
    /^(\s*)use_expo_modules!.*$/m,
    (line, indent) => `${line}\n${indent}${ADAPTER_POD}`,
  );
}

/** `adId: false` leaves the advertising id permission out (child audiences). */
function withLevelPlay(
  config,
  { adId = true, trackingText = TRACKING_TEXT, env = process.env } = {},
) {
  if (env.EXPO_PUBLIC_APP_ENV === 'production' && env.ANDROID_VERSION_CODE) {
    if (env.EXPO_PUBLIC_SENIOR_BANNERS !== 'enabled') throw new Error('Missing production banner flag');
    for (const [name] of VALUES) {
      const id = value(env, name);
      if (!id || id !== env[name] || /^(qa|test|demo|placeholder)/i.test(id)) throw new Error('Missing/invalid ' + name);
    }
  }
  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app['meta-data'] = (app['meta-data'] ?? []).filter(
      (m) => !m.$['android:name'].startsWith('toris.levelplay.'),
    );
    for (const [name, key] of VALUES) {
      if (value(env, name))
        app['meta-data'].push({
          $: {
            'android:name': `toris.levelplay.${key}`,
            'android:value': `id:${value(env, name)}`,
          },
        });
    }
    if (adId) {
      const permissions = (cfg.modResults.manifest['uses-permission'] ?? []).filter(
        (p) => p.$['android:name'] !== AD_ID,
      );
      cfg.modResults.manifest['uses-permission'] = [
        ...permissions,
        { $: { 'android:name': AD_ID } },
      ];
    }
    return cfg;
  });
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = addGradle(cfg.modResults.contents);
    return cfg;
  });
  config = withInfoPlist(config, (cfg) => {
    const plist = cfg.modResults;
    for (const [name, , key] of VALUES) {
      const found = value(env, name);
      if (found) plist[key] = found;
      else delete plist[key];
    }
    plist.NSUserTrackingUsageDescription ??= trackingText;
    plist.NSAdvertisingAttributionReportEndpoint = 'https://postbacks-is.com';
    const ids = new Set((plist.SKAdNetworkItems ?? []).map((item) => item.SKAdNetworkIdentifier));
    for (const id of SKADNETWORK_IDS) ids.add(id);
    plist.SKAdNetworkItems = [...ids].map((id) => ({ SKAdNetworkIdentifier: id }));
    return cfg;
  });
  return withPodfile(config, (cfg) => {
    cfg.modResults.contents = addPod(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withLevelPlay;
Object.assign(module.exports, {
  addGradle,
  addPod,
  value,
  ADAPTER_POD,
  GRADLE_DEPENDENCIES,
  SKADNETWORK_IDS,
  AD_ID,
});
