# 시니어클럽 — 청솔마을 픽셀 RPG

Expo 기반의 계정 없는 Android·iOS 게임이다. 청솔마을에서 산책·낚시·텃밭으로 이어지는 느린 편지와, 기존 여섯 막과 파크골프·알까기·사천성·명인전당을 제공한다. 게임 진행과 설정은 기기에 저장한다. 광고, 이용 분석, 구매 확인과 복원은 플랫폼별 외부 서비스에 의존한다.

Android 패키지는 `com.toris.seniorclub`이다. 앱 버전은 [Expo 설정](apps/mobile/app.json)에서 확인한다. Play는 실제 제출에 사용할 versionCode를 이력보다 높게 할당하고 Xcode Cloud는 Apple 빌드 번호를 별도로 관리한다.

## 개발과 확인

```bash
pnpm install --frozen-lockfile   # CI: Node 24, pnpm 9.14.2
pnpm mobile:start
pnpm mobile:android
pnpm mobile:typecheck
pnpm mobile:lint
pnpm test
pnpm build                       # Android Expo export, 서명된 AAB가 아님
pnpm mobile:test:release-validators
```

Android 네이티브 프로젝트를 처음 생성할 때는 앱 패키지에 맞는 Firebase Android 클라이언트 파일 경로를 `GOOGLE_SERVICES_JSON`으로 제공한다. 로컬 테스트용 구성과 운영용 구성을 구분하고 해당 파일을 저장소에 커밋하지 않는다.

Firebase Analytics의 선택 동의, AdMob의 광고 동의와 개인정보 옵션, Google Play Billing 및 RevenueCat 연동이 있다. 각각의 동작과 확인 범위는 [이용 분석](docs/ANALYTICS.md)과 [수익화](docs/MONETIZATION.md)를 본다. 실제 광고 제공이나 구매·복원 성공은 구현만으로 확인되지 않는다.

## Android와 iOS 출시

Android는 `main`에서 검증과 촬영용 APK 빌드가 시작된다. 같은 SHA의 실제 스크린샷을 검토해 증거를 발급하면 GitHub Actions가 기존 운영 상태를 확인하고 서명된 Play Production 빌드를 제출한다. [Play 출시 안내](docs/PLAY_STORE.md) · [검토와 복구 절차](docs/PLAY_UPLOAD_HANDOFF.md)

iOS는 공유 `SeniorClub` 스킴과 Xcode Cloud의 `main` 아카이브 경로를 사용한다. 운영용 광고·Apple 상품과 RevenueCat 설정, App Store Connect의 처리 상태와 심사 제출은 따로 확인한다. [iOS 출시 절차](docs/IOS_RELEASE.md)

스토어 대표 이미지의 준비 상태와 검증 방법은 [Play 출시 안내](docs/PLAY_STORE.md)에서 확인한다.

앱의 개인정보 처리방침 URL과 광고 판매자 파일 URL은 [`public-policy-url.js`](apps/mobile/src/config/public-policy-url.js)에 설정돼 있다. 실제 접근성과 내용은 출시 전 확인한다. 이 저장소의 정리는 기존 외부 서비스, 계정, 사용자 데이터 또는 서명 자격 증명에 대한 변경 지시가 아니다.

## 게임 자료와 이전 이력

- [Android 게임 기획](design/gdd/android-game-plan.md), [스토리](design/story/story-bible.md), [UI 사양](design/design/android-ui-spec.md)
- [픽셀 아트 파이프라인](design/art/pixel-art-pipeline.md): `node tools/pixel-art/build.mjs`
- 이전 커뮤니티 서비스와 출시 이력은 Git에서 확인한다. 예: `git show 4403ab76:docs/PLAY_STORE.md` 또는 `git log --all -- docs/PLAY_STORE.md`. 당시 기록을 현재 배포 지시나 새 릴리스의 검증 결과로 사용하지 않는다.
