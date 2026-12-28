import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
const workflow = fs.readFileSync(new URL('../../../.github/workflows/android-play-production.yml', import.meta.url), 'utf8');
const deploy = fs.readFileSync(new URL('../../../.github/workflows/deploy-main.yml', import.meta.url), 'utf8');
const internal = fs.readFileSync(new URL('../../../.github/workflows/android-play-internal.yml', import.meta.url), 'utf8');
const qa = fs.readFileSync(new URL('../../../.github/workflows/android-play-qa.yml', import.meta.url), 'utf8');
function step(name) {
  const marker = `      - name: ${name}`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1);
  const end = workflow.indexOf('\n      - name:', start + marker.length);
  return workflow.slice(start, end < 0 ? undefined : end);
}
test('reviewed main deployment retains upstream success and explicit binary update policy', () => {
  assert.match(deploy, /needs: \[quality\]/);
  assert.match(deploy, /needs\.quality\.result == 'success'/);
  assert.doesNotMatch(deploy, /aws-actions\/|AWS_ROLE_TO_ASSUME|ECS_SERVICE/);
  assert.match(deploy, /binary_update: true/);
  assert.match(workflow, /workflow_call:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /refs\/heads\/main/);
  assert.match(workflow, /inputs\.binary_update && 'completed' \|\| 'draft'/);
  assert.match(workflow, /env\.SUBMIT_TO_PLAY == 'true'/);
});
test('manual release defaults to no upload and explicitly opts into published binary validation', () => {
  const dispatch = workflow.slice(workflow.indexOf('  workflow_dispatch:'), workflow.indexOf('\npermissions:'));
  assert.match(dispatch, /binary_update:[\s\S]*?default: false/);
  assert.match(dispatch, /submit_to_play:[\s\S]*?default: false/);
  assert.match(workflow.slice(0, workflow.indexOf('  workflow_dispatch:')), /submit_to_play:[\s\S]*?default: false/);
  assert.match(deploy, /submit_to_play: false/);
  assert.match(workflow, /SUBMIT_TO_PLAY: \$\{\{ inputs.submit_to_play \}\}/);
});

test('main caller explicitly forwards reviewed evidence with artifact read permission', () => {
  assert.match(deploy, /github\.event_name == 'workflow_dispatch' && inputs\.screenshot_evidence_run_id != ''/);
  assert.match(deploy, /screenshot_evidence_run_id: \$\{\{ inputs.screenshot_evidence_run_id \}\}/);
  const android = deploy.slice(deploy.indexOf('\n  android:'), deploy.indexOf('\n  authorize:'));
  assert.match(android, /permissions:\n      contents: read\n      actions: read/);
  assert.match(android, /submit_to_play: false/);
  assert.doesNotMatch(android, /submit_to_play: true/);
});

test('main push only runs CI and no-credential capture APK; only the issuer completion can auto-submit', () => {
  const qualify = deploy.slice(deploy.indexOf('\n  authorize:'), deploy.indexOf('\n  resume:'));
  const resume = deploy.slice(deploy.indexOf('\n  resume:'));
  assert.match(deploy, /workflow_run:\n    workflows: \[Android Play reviewed screenshot evidence\]\n    types: \[completed\]\n    branches: \[main\]/);
  assert.match(deploy, /qa:[\s\S]*?needs: \[quality\][\s\S]*?github.event_name == 'push'[\s\S]*?android-play-qa.yml/);
  assert.match(qualify, /authorize-play-resume.py authorize/);
  assert.match(qualify, /ref: \$\{\{ github.sha \}\}/);
  assert.doesNotMatch(qualify + qa, /secrets[.:]|environment:|androidpublisher|direct-play-release.py|head_sha/);
  assert.match(qa, /assembleRelease/);
  assert.match(qa, /name: android-play-qa-\$\{\{ github.sha \}\}/);
  assert.match(resume, /needs: \[authorize\]/);
  assert.match(resume, /ci_run_id: \$\{\{ needs.authorize.outputs.ci_run_id \}\}/);
  assert.match(resume, /screenshot_evidence_run_id: \$\{\{ needs.authorize.outputs.issuer_run_id \}\}/);
  assert.match(resume, /submit_to_play: true/);
});

test('internal caller requires and forwards exact screenshot evidence with artifact read permission', () => {
  const input = internal.slice(internal.indexOf('      screenshot_evidence_run_id:'), internal.indexOf('      submit_to_play:'));
  assert.match(input, /required: true/);
  assert.match(input, /type: string/);
  assert.match(internal, /permissions:\n  contents: read\n  actions: read\n/);
  assert.match(internal, /uses: \.\/\.github\/workflows\/android-play-production.yml/);
  assert.match(internal, /screenshot_evidence_run_id: \$\{\{ inputs.screenshot_evidence_run_id \}\}/);
  assert.match(internal, /binary_update: false/);
});

test('quality, live endpoints and strict screenshot provenance remain before native build', () => {
  const build = workflow.indexOf('pnpm exec expo prebuild');
  for (const gate of ['pnpm lint', 'pnpm typecheck', 'pnpm test', 'scripts/direct-android-release.test.mjs', 'scripts/direct_play_release_test.py', 'scripts/validate-merged-android-manifest.test.mjs', 'expo-doctor@1.20.1', 'pnpm release:android:preflight', 'node scripts/validate-release-endpoints.mjs']) {
    assert.ok(workflow.indexOf(gate) > 0 && workflow.indexOf(gate) < build, gate);
  }
  assert.match(step('Bind final screenshot evidence to checked-out commit'), /manifest\?\.capture\?\.commit !== process\.env\.GITHUB_SHA/);
  assert.doesNotMatch(step('Bind final screenshot evidence to checked-out commit'), /^        if:/m);
  assert.match(step('Validate published app update'), /pnpm validate:manifest/);
  assert.match(step('Verify Play service account'), /toris-play-uploader@toris-play-uploader/);
});

test('game release does not require or inject retired API and web origins', () => {
  assert.doesNotMatch(workflow, /EXPO_PUBLIC_API_URL|EXPO_PUBLIC_WEB_URL/);
  assert.doesNotMatch(workflow, /d33totqtaqpyfs\.cloudfront\.net|senior\.toris\.kr/);
  assert.doesNotMatch(workflow, /KAKAO_NATIVE_APP_KEY|kakao-key-hashes|PLAY_APP_SIGNING_CERTIFICATE_BASE64|pnpm test:release-validators/);
  assert.doesNotMatch(workflow, /GOOGLE_SERVICES_JSON|google-services|google_services/);
  assert.match(workflow, /EXPO_PUBLIC_ANALYTICS_URL: .*vars\.EXPO_PUBLIC_ANALYTICS_URL/);
  assert.match(step('Fail if release configuration is missing'), /direct-play-release\.py check-signing/);
  assert.match(step('Run production release preflight with final screenshot evidence'), /pnpm release:android:preflight/);
  assert.match(step('Validate published app update'), /node scripts\/validate-release-endpoints\.mjs/);
});
test('all release modes consume exact issuer evidence before preflight and Play edits', () => {
  const receive = step('Receive exact reviewed screenshot evidence');
  const preflight = step('Run production release preflight with final screenshot evidence');
  assert.doesNotMatch(receive + preflight, /^        if:/m);
  assert.match(workflow, /SCREENSHOT_EVIDENCE_RUN_ID: \$\{\{ inputs.screenshot_evidence_run_id \}\}/);
  assert.match(receive, /python3 -B .github\/scripts\/download-play-screenshot-evidence.py/);
  assert.match(preflight, /FINAL_SCREENSHOT_MANIFEST: \$\{\{ steps.screenshot_evidence.outputs.manifest \}\}/);
  assert.match(preflight, /steps.screenshot_evidence.outputs.provenance/);
  assert.match(workflow, /permissions:\n  contents: read\n  actions: read\n/);
  assert.doesNotMatch(workflow, /store-listing\/screenshots\/final\/ko-KR\/manifest.json/);
  const playEdit = workflow.indexOf('      - name: Allocate versionCode from Play history');
  assert.ok(workflow.indexOf(receive) < workflow.indexOf(preflight));
  assert.ok(workflow.indexOf(preflight) < playEdit);
  assert.ok(workflow.indexOf(receive) < workflow.indexOf('${{ secrets.'));
  assert.match(step('Verify Play service account'), /if: \$\{\{ env.SUBMIT_TO_PLAY == 'true' \}\}/);
  assert.match(step('Recheck trusted source before using release credentials'), /authorize-play-resume.py current/);
  assert.match(step('Check out repository'), /persist-credentials: false/);
});
test('bounded native build uses the upload keystore and signing identity is verified on the exact AAB', () => {
  const build = step('Build Play production AAB directly');
  assert.ok(build.indexOf('expo prebuild') < build.indexOf('release-signing.gradle'));
  assert.ok(build.indexOf('release-signing.gradle') < build.indexOf('./gradlew'));
  assert.match(build, /ANDROID_UPLOAD_KEYSTORE_BASE64/);
  assert.match(step('Validate exact signed AAB'), /direct-play-release.py validate/);
  assert.match(build, /--max-workers=2/);
  assert.match(build, /-Xmx4g -XX:MaxMetaspaceSize=1g/);
  assert.doesNotMatch(build, /reactNativeArchitectures|genkey/);
});

test('signing is fail closed, secrets cleaned and only exact AAB evidence retained', () => {
  assert.match(step('Fail if release configuration is missing'), /check-signing/);
  assert.doesNotMatch(workflow, /eas-cli|EXPO_TOKEN|--latest|set -x/);
  assert.match(step('Build Play production AAB directly'), /release-signing.gradle/);
  assert.match(step('Validate exact signed AAB'), /sha256sum --check/);
  assert.match(step('Validate exact signed AAB'), /node scripts\/validate-merged-android-manifest\.mjs "\$EVIDENCE_DIR\/merged-manifest\.xml"/);
  assert.match(step('Submit exact validated artifact to Play'), /direct-play-release.py upload/);
  assert.match(step('Upload release evidence'), /retention-days: 30/);
  assert.match(step('Remove temporary release configuration'), /always\(\)/);
  assert.match(step('Remove temporary release configuration'), /upload.keystore/);
  assert.match(step('Remove temporary release configuration'), /senior-club-play-service-account.json/);
});

test('only exact upload intent can cross the serialized upload boundary', () => {
  const mark = step('Preserve non-overwritable upload intent before any bundle upload');
  assert.match(mark, /android-play-upload-intent-\$\{\{ env.PLAY_TRACK \}\}-\$\{\{ github.sha \}\}/);
  assert.match(mark, /overwrite: false/);
  assert.match(mark, /if-no-files-found: error/);
  assert.match(workflow, /group: android-play-release\n  cancel-in-progress: false/);
  assert.ok(workflow.indexOf(mark) < workflow.indexOf(step('Submit exact validated artifact to Play')));
});
