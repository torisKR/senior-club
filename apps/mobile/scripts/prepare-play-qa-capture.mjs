import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const app = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;
const action = process.argv[2];
if (action === 'fixture') {
  // Public, nonfunctional stand-in: satisfies the native plugin without a real project,
  // deployment environment or credential. It must never be used for a Play AAB.
  const projectNumber = '123456789012';
  fs.writeFileSync(process.env.GOOGLE_SERVICES_JSON, JSON.stringify({
    project_info: { project_number: projectNumber, project_id: 'demo-senior-club' },
    client: [{
      client_info: {
        mobilesdk_app_id: `1:${projectNumber}:android:0123456789abcdef`,
        android_client_info: { package_name: app.android.package },
      },
      api_key: [{ current_key: 'QA-NOT-A-REAL-KEY' }],
    }],
    configuration_version: '1',
  }), { flag: 'wx' });
} else if (action === 'evidence') {
  const sha = process.env.GITHUB_SHA;
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('QA requires the full source SHA');
  const buildTools = path.join(process.env.ANDROID_HOME, 'build-tools');
  const tools = fs.readdirSync(buildTools).filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  if (!tools) throw new Error('Android SDK build tools are required');
  const tool = (name, args) => execFileSync(path.join(buildTools, tools, name), args, { encoding: 'utf8' });
  const apk = 'android/app/build/outputs/apk/release/app-release.apk';
  const entries = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (!entries.split('\n').includes('assets/index.android.bundle')) {
    throw new Error('QA APK must contain its standalone JS bundle');
  }
  const reported = tool('aapt', ['dump', 'badging', apk]);
  const version = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(reported);
  if (!version || version[1] !== app.android.package || Number(version[2]) !== app.android.versionCode ||
      version[3] !== app.version || /^application-debuggable/m.test(reported)) {
    throw new Error('QA APK is not the expected release-mode app and version');
  }
  const certificates = [...tool('apksigner', ['verify', '--print-certs', apk])
    .matchAll(/^.*certificate SHA-256 digest: ([0-9a-f]{64})$/gmi)]
    .map((match) => match[1].toLowerCase());
  const expectedCert = createHash('sha256').update(execFileSync('keytool', [
    '-exportcert', '-keystore', 'android/app/debug.keystore', '-storepass', 'android', '-alias', 'androiddebugkey',
  ])).digest('hex');
  if (!certificates.length || certificates.some((cert) => cert !== expectedCert)) {
    throw new Error('QA APK must use the template debug certificate');
  }
  const artifact = 'senior-club-qa.apk';
  const output = path.join(process.env.RUNNER_TEMP, 'android-play-qa');
  fs.mkdirSync(output);
  fs.copyFileSync(apk, path.join(output, artifact), fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(path.join(output, 'capture-source.json'), JSON.stringify({
    commit: sha,
    package: app.android.package,
    versionName: app.version,
    versionCode: app.android.versionCode,
    runId: process.env.GITHUB_RUN_ID,
    artifact,
    artifactSha256: createHash('sha256').update(fs.readFileSync(apk)).digest('hex'),
    buildProfile: 'preview',
    signing: 'QA debug certificate, not Play upload or app signing',
    certificateSha256: expectedCert,
    firebase: 'nonfunctional fixture',
  }, null, 2) + '\n', { flag: 'wx' });
  fs.writeFileSync(path.join(output, 'source-commit.txt'), sha + '\n', { flag: 'wx' });
} else {
  throw new Error('Expected fixture or evidence');
}
