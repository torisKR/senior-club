Pod::Spec.new do |s|
  s.name = 'TorisAdsNative'
  s.version = '1.0.0'
  s.summary = 'Device facts for the Toris ads code'
  s.license = 'UNLICENSED'
  s.author = 'Toris'
  s.homepage = 'https://github.com/torisKR'
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.swift_version = '5.9'
  s.source_files = '**/*.swift'
end
