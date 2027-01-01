import type { ConfigContext, ExpoConfig } from 'expo/config';
import {
  AndroidConfig, withAndroidManifest, withDangerousMod,
} from 'expo/config-plugins';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { IOS_DEVELOPMENT_BUNDLE_ID, validateIOSRelease } from './scripts/ios-release-environment.cjs';

const WORK_DATABASE_KEEP_RULE = '-keep class androidx.work.impl.WorkDatabase_Impl { public <init>(); }';

// Room creates this generated database through reflection during Android startup.
const withWorkDatabaseKeepRule = (config: ExpoConfig) => withDangerousMod(config, ['android', async (mod) => {
  const path = join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
  const contents = await readFile(path, 'utf8');
  if (!contents.includes(WORK_DATABASE_KEEP_RULE)) {
    await writeFile(path, `${contents.trimEnd()}\n\n${WORK_DATABASE_KEEP_RULE}\n`);
  }
  return mod;
}]);

// A Play purchase may open a banking app; singleTask can cancel that flow.
const withBillingSafeActivity = (config: ExpoConfig) => withAndroidManifest(config, (mod) => {
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
  activity.$['android:launchMode'] = 'singleTop';
  return mod;
});

// screenOrientation=portrait makes Play imply a required screen.portrait feature and filter devices.
const PORTRAIT_SCREEN_FEATURE = 'android.hardware.screen.portrait';
const withOptionalPortraitScreen = (config: ExpoConfig) => withAndroidManifest(config, (mod) => {
  const manifest = mod.modResults.manifest;
  const features = (manifest['uses-feature'] ?? []).filter(
    (feature) => feature.$['android:name'] !== PORTRAIT_SCREEN_FEATURE,
  );
  manifest['uses-feature'] = [
    ...features,
    { $: { 'android:name': PORTRAIT_SCREEN_FEATURE, 'android:required': 'false' } },
  ];
  return mod;
});

export default ({ config }: ConfigContext): ExpoConfig => {
  const iosRelease = process.env.SENIOR_CLUB_IOS_RELEASE === '1'
    ? validateIOSRelease(process.env)
    : undefined;
  const versionCode = process.env.ANDROID_VERSION_CODE;
  if (versionCode !== undefined && (!/^[1-9][0-9]*$/.test(versionCode) || Number(versionCode) > 2100000000)) {
    throw new Error('ANDROID_VERSION_CODE must be a positive Android version code.');
  }

  return {
    ...config,
    ios: {
      ...config.ios,
      bundleIdentifier: iosRelease?.bundleId ?? IOS_DEVELOPMENT_BUNDLE_ID,
    },
    android: {
      ...config.android,
      blockedPermissions: [...(config.android?.blockedPermissions ?? []), 'com.google.android.gms.permission.AD_ID'],
      ...(versionCode ? { versionCode: Number(versionCode) } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      withBillingSafeActivity,
      withOptionalPortraitScreen,
      withWorkDatabaseKeepRule,
      'expo-iap',
      ['./plugins/with-levelplay', { adId: false }],
    ],
  } as ExpoConfig;
};
