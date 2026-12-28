import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getExpoExportViolation } from './validate-android-exports.mjs';

for (const track of ['production', 'internal']) {
  test(`${track} uses a direct signed Gradle build, never EAS`, () => {
    const entry = fs.readFileSync(new URL(`../../../.github/workflows/android-play-${track}.yml`, import.meta.url), 'utf8');
    assert.doesNotMatch(entry, /eas-cli|EXPO_TOKEN/);
    const workflow = fs.readFileSync(new URL('../../../.github/workflows/android-play-production.yml', import.meta.url), 'utf8');
    assert.doesNotMatch(workflow, /eas-cli|EXPO_TOKEN|EAS_BUILD_ID/);
    assert.match(workflow, /expo prebuild --platform android --clean --no-install/);
    assert.match(workflow, /\.\/gradlew :app:bundleRelease --no-daemon/);
    assert.match(workflow, /ANDROID_UPLOAD_KEYSTORE_BASE64/);
    assert.match(workflow, /ANDROID_UPLOAD_CERT_SHA256/);
    assert.match(workflow, /direct-play-release.py validate/);
    assert.match(workflow, /direct-play-release.py upload/);
    assert.match(workflow, /group: android-play-release/);
    assert.match(workflow, /GITHUB_RUN_ATTEMPT.*1/);
  });
}

test('Expo manifest requires the launcher but not the retired Kakao callback', () => {
  const main = 'activity:.MainActivity';
  const legacy = 'activity:com.kakao.sdk.auth.AuthCodeHandlerActivity';
  assert.equal(getExpoExportViolation([main]), null);
  assert.equal(getExpoExportViolation([main, legacy]), null);
  assert.match(getExpoExportViolation([legacy]), /MainActivity/);
  assert.match(getExpoExportViolation([main, main]), /중복/);
  assert.match(getExpoExportViolation([main, 'activity:com.example.Unreviewed']), /예상하지 않은/);
});

test('production manifest does not depend on unused community origins and keeps native checks', () => {
  const mobileRoot = path.resolve(import.meta.dirname, '..');
  const env = {
    ...process.env,
    CI: '1',
    EXPO_NO_DOTENV: '1',
    EXPO_PUBLIC_APP_ENV: 'production',
    KAKAO_NATIVE_APP_KEY: '0'.repeat(32), // Test fixture only; never an actual key.
  };
  delete env.GOOGLE_SERVICES_JSON;
  delete env.EXPO_PUBLIC_ANALYTICS_URL;
  delete env.EXPO_PUBLIC_API_URL;
  delete env.EXPO_PUBLIC_WEB_URL;
  const run = (overrides = {}) => spawnSync(process.execPath, ['scripts/validate-android-manifest.mjs'], {
    cwd: mobileRoot,
    env: { ...env, ...overrides },
    encoding: 'utf8',
    timeout: 60_000,
  });

  for (const overrides of [{}, { EXPO_PUBLIC_API_URL: 'not-a-url', EXPO_PUBLIC_WEB_URL: 'not-a-url',
    GOOGLE_SERVICES_JSON: 'ignored-missing-file', EXPO_PUBLIC_ANALYTICS_URL: 'https://collector.example.test/v1/senior-club/events' }]) {
    const result = run(overrides);
    assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
    assert.match(result.stdout, /Android package=com\.toris\.seniorclub/);
    assert.match(result.stdout, /android:allowBackup=false/);
    assert.match(result.stdout, /활성 Android 권한/);
  }
});

test('Android 13–15 keeps the BackHandler path for closing activities and confirming exit', () => {
  const result = spawnSync(process.execPath, ['scripts/introspect-android.mjs'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, CI: '1', EXPO_NO_DOTENV: '1' },
    encoding: 'utf8', timeout: 60_000, maxBuffer: 20 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  assert.equal(config.android.predictiveBackGestureEnabled, false);
  const app = config._internal.modResults.android.manifest.manifest.application[0];
  assert.equal(app.$['android:enableOnBackInvokedCallback'], 'false');
});
