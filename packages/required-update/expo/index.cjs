const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const android = path.resolve(__dirname, '../android');
const source = path.resolve(__dirname, '../ios/TorisStoreUpdate.m');
const provider = 'com.toris.storeupdate.TorisUpdateProvider';

function androidRelease(mod, playPackage) {
  const app = path.join(mod.modRequest.platformProjectRoot, 'app');
  const java = path.relative(app, path.join(android, 'src/main/java'));
  fs.accessSync(path.join(app, java, 'com/toris/storeupdate/TorisUpdateProvider.java'));
  const gradle = mod.modResults;
  if (gradle.language !== 'groovy') throw new Error('Expected Expo Groovy app build');
  const block = [
    "android.sourceSets.release.java.srcDir('" + java + "')",
    "dependencies { releaseImplementation 'com.google.android.play:app-update:2.1.0' }",
  ].join('\n');
  const other = gradle.contents.replace(block, '');
  if (/com\.google\.android\.play:app-update|app[-.]update\b|TorisUpdateProvider|required-update\/android/.test(other)) {
    throw new Error('Conflicting Play update dependency or source set');
  }

  // A main manifest provider would also load in debug, without the release dependency.
  const overlay = path.join(app, 'src/release/AndroidManifest.xml');
  const template = fs.readFileSync(path.join(android, 'provider.xml'), 'utf8');
  const xml = '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application>\n' + template.replace('REPLACE_WITH_PLAY_PACKAGE', playPackage) +
    '</application></manifest>\n';
  if (fs.existsSync(overlay)) {
    if (fs.readFileSync(overlay, 'utf8') !== xml) throw new Error('Conflicting Android release manifest');
  } else if (!mod.modRequest.introspect) {
    fs.mkdirSync(path.dirname(overlay), { recursive: true });
    fs.writeFileSync(overlay, xml, { flag: 'wx' });
  }
  if (other === gradle.contents) gradle.contents += '\n' + block + '\n';
  return mod;
}

function iosMain(mod) {
  fs.accessSync(source);
  const project = mod.modResults;
  const apps = Object.entries(project.pbxNativeTargetSection()).filter(([, target]) =>
    target.productType?.replaceAll('"', '') === 'com.apple.product-type.application');
  if (apps.length !== 1) throw new Error('Expected one iOS application target');
  const [[target, app]] = apps;
  const objects = project.hash.project.objects;
  const mainGroup = project.getFirstProject().firstProject.mainGroup;
  const relative = path.relative(mod.modRequest.platformProjectRoot, source);

  for (const [phase, name] of [['Sources', 'TorisStoreUpdate.m'], ['Frameworks', 'StoreKit.framework']]) {
    const phases = app.buildPhases.filter(p => p.comment === phase);
    if (phases.length !== 1) throw new Error('Expected one main ' + phase + ' phase');
    const files = objects['PBX' + phase + 'BuildPhase'][phases[0].value].files;
    const refs = Object.entries(objects.PBXFileReference).filter(([, ref]) =>
      ref.path && path.basename(ref.path.replaceAll('"', '')) === name);
    if (refs.length === 0) {
      const added = phase === 'Sources'
        ? project.addSourceFile(relative, { target, compilerFlags: '-fobjc-arc' }, mainGroup)
        : project.addFramework(name, { target });
      if (!added) throw new Error('Cannot link ' + name);
      continue;
    }
    const [[id, ref]] = refs;
    const linked = files.map(f => objects.PBXBuildFile[f.value]).filter(f => f.fileRef === id);
    if (refs.length !== 1 || linked.length !== 1) throw new Error('Duplicate or misplaced ' + name);
    const filePath = ref.path.replaceAll('"', '');
    if (phase === 'Sources') {
      const elsewhere = Object.values(objects.PBXSourcesBuildPhase).some(p =>
        p.files && p.files !== files && p.files.some(f => objects.PBXBuildFile[f.value].fileRef === id));
      if (elsewhere || filePath !== relative || linked[0].settings?.COMPILER_FLAGS !== '"-fobjc-arc"') {
        throw new Error('Conflicting update source, target or ARC flags');
      }
    } else if (filePath !== 'System/Library/Frameworks/StoreKit.framework' ||
      ref.sourceTree.replaceAll('"', '') !== 'SDKROOT') throw new Error('Expected system StoreKit framework');
  }
  return mod;
}

module.exports = function withRequiredUpdate(config, { playPackage, iosOnly } = {}) {
  const internal = config._internal;
  if (internal.torisRequiredUpdate) throw new Error('Duplicate required-update plugin');
  internal.torisRequiredUpdate = true;
  const { withXcodeProject, withAppBuildGradle, withAndroidManifest } =
    createRequire(path.join(internal.projectRoot, 'package.json'))('expo/config-plugins');
  config = withXcodeProject(config, iosMain);
  if (iosOnly) return config;
  if (!/^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/.test(playPackage)) throw new Error('Missing fixed Play package');
  if (config.android?.package !== playPackage) {
    if (/\.(qa|test|debug|dev|staging|internal|sandbox|beta)$/.test(config.android?.package)) return config;
    throw new Error('Play package mismatch');
  }
  config = withAndroidManifest(config, mod => {
    const providers = mod.modResults.manifest.application[0].provider ?? [];
    if (providers.some(p => p.$['android:name'] === provider ||
      p.$['android:authorities']?.endsWith('.toris-store-update'))) throw new Error('Duplicate main update provider');
    return mod;
  });
  return withAppBuildGradle(config, mod => androidRelease(mod, playPackage));
};
