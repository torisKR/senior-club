// Creates a new, disposable Expo project. Never copy .env, signing files, or native builds.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const workspace = mkdtempSync(join(tmpdir(), 'senior-club-offline-'));
const app = join(workspace, 'apps/mobile');
const read = file => JSON.parse(readFileSync(join(root, file), 'utf8'));
const write = (file, value) => writeFileSync(join(app, file), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
mkdirSync(app, { recursive: true });
const base = read('../../package.json');
delete base.pnpm.patchedDependencies;
write('../../package.json', base);
for (const file of ['pnpm-workspace.yaml', 'pnpm-lock.yaml', 'shared/design']) {
  cpSync(join(root, '../..', file), join(workspace, file), { recursive: true });
}
for (const file of ['assets', 'metro.config.js', 'tsconfig.json', 'src']) {
  cpSync(join(root, file), join(app, file), {
    recursive: true,
    filter: path => !path.endsWith('.test.ts') && !path.endsWith('/src/ads') &&
      !path.endsWith('/analytics/sdk.android.ts') && !path.endsWith('/config/public-policy-url.d.ts') &&
      !/\/billing\/(AppBillingProvider|revenuecat|revenuecat-observer|expo-iap-billing|storekit-billing)\.tsx?$/.test(path),
  });
}
const pkg = read('package.json');
for (const name of ['unity-levelplay-mediation', 'react-native-purchases', 'expo-iap']) delete pkg.dependencies[name];
pkg.scripts = {};
write('package.json', pkg);
const ios = process.argv.includes('--ios');
if (ios && process.argv.includes('--android')) throw new Error('Select a single QA platform');
const config = read('app.json');
const id = 'com.toris.seniorclub.qa';
Object.assign(config.expo, { name: '청솔 QA', slug: 'senior-club-offline', scheme: 'seniorclubqa', platforms: [ios ? 'ios' : 'android'] });
delete config.expo.owner;
delete config.expo.extra.eas;
config.expo.android.package = id;
config.expo.ios.bundleIdentifier = id;
// The offline QA build has no ads SDK: drop its setup and the device-facts module.
config.expo.android.blockedPermissions.push('android.permission.INTERNET', 'com.google.android.gms.permission.AD_ID');
write('app.json', config);
mkdirSync(join(app, 'src/ads'));
write('src/ads/AdsProvider.tsx', 'export function AdsProvider({ children }) { return children; }');
write('src/ads/HomeBannerAd.tsx', 'export function HomeBannerAd() { return null; }');
write('src/ads/AdsPrivacySettings.tsx', 'export function AdsPrivacySettings() { return null; }');
write('src/ads/availability.ts', 'export function bannerEnabled() { return false; }');
const { PRIVACY_POLICY_URL } = createRequire(import.meta.url)('../src/config/public-policy-url.js');
write('src/config/public-policy-url.js', 'module.exports = ' + JSON.stringify({ PRIVACY_POLICY_URL }));
write('src/billing/AppBillingProvider.tsx', `
import { createFakeBilling } from './fake-billing';
import { BillingProvider } from './BillingProvider';
import { CosmeticBillingProvider } from './CosmeticBillingProvider';
import { COSMETIC_PRODUCTS } from './cosmetic-products';
import { createCosmeticTokenStore, createPlusTokenStore } from './plus-token-store';
import { Alert } from 'react-native';
import { BillingError } from './billing-port';
import { expoSecureKeyValueStore as storage } from '../auth/session-store';
const fake = createFakeBilling();
const ledgerKey = id => 'qa.store.' + id;
const billing = {
  ...fake.billing,
  async productPrice(id) {
    const price = await fake.billing.productPrice(id);
    if (!price || !${ios}) return price;
    return COSMETIC_PRODUCTS.some(item => item.id === id) ? '₩2,200' : '₩4,400';
  },
  async ownedTokens(id) {
    if (id) {
      const receipt = await storage.getItemAsync(ledgerKey(id));
      if (receipt) fake.seedOwnedProduct(id, receipt);
    }
    return fake.billing.ownedTokens(id);
  },
  async buy(id) {
    const product = COSMETIC_PRODUCTS.find(item => item.id === id);
    if (!product) throw new BillingError('product-invalid', id);
    const accepted = await new Promise(resolve => {
      Alert.alert('모의 결제 · 청구 없음', product.name, [
        { text: '취소', onPress: () => resolve(false) },
        { text: '테스트 구매', onPress: () => resolve(true) },
      ], { cancelable: false });
    });
    if (!accepted) throw new BillingError('user-cancelled', id);
    const purchase = await fake.billing.buy(id);
    await storage.setItemAsync(ledgerKey(id), purchase.purchaseToken);
    return purchase;
  },
};
const tokens = createPlusTokenStore();
const stores = Object.fromEntries(COSMETIC_PRODUCTS.map(({ id }) => [id, createCosmeticTokenStore(id)]));
export function AppBillingProvider({ children }) {
  return <BillingProvider billing={billing} tokens={tokens}>
    <CosmeticBillingProvider billing={billing} stores={stores}>{children}</CosmeticBillingProvider>
  </BillingProvider>;
}
`);
if (ios || process.argv.includes('--android')) {
  const env = { ...process.env, EXPO_NO_TELEMETRY: '1', EXPO_NO_DOTENV: '1' };
  const opts = { cwd: app, env, stdio: ['ignore', 2, 2] };
  execFileSync('corepack', ['pnpm', 'install', '--prefer-offline', '--no-frozen-lockfile', '--ignore-scripts', '--child-concurrency=1'], { ...opts, cwd: workspace });
  if (ios) {
    execFileSync('corepack', ['pnpm', 'exec', 'expo', 'prebuild', '--platform', 'ios', '--no-install'], opts);
    const delegateFile = 'ios/QA/AppDelegate.swift';
    const delegate = readFileSync(join(app, delegateFile), 'utf8');
    const offline = delegate.replace(/#if DEBUG[\s\S]*?#else\n( +return Bundle.main[^\n]+)\n#endif/, '$1')
      .replace('let delegate = ReactNativeDelegate()', 'URLProtocol.registerClass(OfflineProtocol.self)\n    let delegate = ReactNativeDelegate()');
    if (offline.includes('RCTBundleURLProvider') || !offline.includes('URLProtocol.registerClass')) throw new Error('Unexpected QA AppDelegate');
    write(delegateFile, 'import Foundation\n' + offline + `
private final class OfflineProtocol: URLProtocol {
  override class func canInit(with request: URLRequest) -> Bool {
    guard let scheme = request.url?.scheme else { return false }
    return ["http", "https"].contains(scheme.lowercased())
  }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
  }
  override func stopLoading() {}
}
`);
    // CocoaPods removes .xcode.env.updates without expo-updates. The local
    // override is sourced again after Expo sets SKIP_BUNDLING for Debug.
    write('ios/.xcode.env.local', [
      'export NODE_BINARY=$(command -v node)',
      'export EXPO_SKIP_FINGERPRINT_EMBED=1',
      'export RCT_NO_LAUNCH_PACKAGER=1',
      'unset SKIP_BUNDLING',
      'export FORCE_BUNDLING=1',
      '',
    ].join('\n'));
    console.log(workspace);
    process.exit(0);
  }
  // No HTTP codecs or outbound fetch in offline QA. Replace only the disposable
  // copy, unlinking first because pnpm can share hard links with its cache.
  const interceptor = realpathSync(join(app, 'node_modules/expo/android/src/main/java/expo/modules/fetch/TransparentCompressionInterceptor.kt'));
  if (!interceptor.startsWith(realpathSync(workspace) + '/')) throw new Error('Expected isolated Expo installation');
  unlinkSync(interceptor);
  writeFileSync(interceptor, `package expo.modules.fetch
import okhttp3.Interceptor
import okhttp3.Response
object TransparentCompressionInterceptor : Interceptor {
  override fun intercept(chain: Interceptor.Chain): Response =
    throw java.io.IOException("Offline QA")
}
`);
  execFileSync('corepack', ['pnpm', 'exec', 'expo', 'prebuild', '--platform', 'android', '--no-install'], opts);
  const manifest = readFileSync(join(app, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const gradle = readFileSync(join(app, 'android/app/build.gradle'), 'utf8');
  if (!manifest.includes('android.permission.INTERNET" tools:node="remove"') ||
      !gradle.includes("applicationId 'com.toris.seniorclub.qa'") || !gradle.includes('    buildTypes {')) {
    throw new Error('Unexpected QA native configuration');
  }
  write('android/app/build.gradle', gradle.replace('    buildTypes {', `    buildTypes {
        offlineQa {
            initWith debug
            signingConfig signingConfigs.debug
            debuggable false
            matchingFallbacks = ['release']
            minifyEnabled true
            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"
        }`) + `\nconfigurations.configureEach { exclude group: 'org.brotli', module: 'dec' }\n`);
}
console.log(workspace);
