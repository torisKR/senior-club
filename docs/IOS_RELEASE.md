# 시니어클럽 첫 iOS 출시

iPhone 대상. 마케팅 버전은 `apps/mobile/app.json`에서 확인한다. 첫 iOS 출시 범위에는 마을의 AdMob 배너와 영구 광고 제거·꾸미기 3종이 포함된다. [App Store Connect 앱 레코드](https://appstoreconnect.apple.com/apps/6844457258/distribution/ios/version/inflight)와 [iOS AdMob 배너](https://admob.google.com/v2/apps/2787129523/adunits/list)를 만들었다. 아직 심사 제출이나 광고 게재를 뜻하지 않는다. Android 패키지와 기존 광고·결제 식별자는 그대로다.

## 운영 입력값

| Xcode Cloud 환경변수 | 확인할 위치와 값 |
| --- | --- |
| `SENIOR_CLUB_IOS_BUNDLE_ID` | `com.toris.seniorclub` (Apple 팀 `THK98GGA2Z`, 앱 ID `6844457258`) |
| `EXPO_PUBLIC_ADMOB_IOS_APP_ID` | `ca-app-pub-3004906966180197~2787129523` |
| `EXPO_PUBLIC_ADMOB_IOS_BANNER_ID` | `ca-app-pub-3004906966180197/7472479995` |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY` | 동일 Bundle ID의 RevenueCat Apple 앱 공개 SDK 키 `appl_…`. 비밀 API 키 아님 |
| `EXPO_PUBLIC_IOS_IAP_REMOVE_ADS` | `seniorclub.remove_ads` (광고 제거) |
| `EXPO_PUBLIC_IOS_IAP_NACRE_PUTTER` | `seniorclub.cosmetic.nacre_putter` (매화 나전 퍼터) |
| `EXPO_PUBLIC_IOS_IAP_CELADON_STONES` | `seniorclub.cosmetic.celadon_stones` (청자 은별 바둑알) |
| `EXPO_PUBLIC_IOS_IAP_PLUM_TILES` | `seniorclub.cosmetic.plum_tiles` (매화 자개 패두리) |

App Store Connect에 비소모성 상품 초안 4종을 등록했다. 가격·통화는 StoreKit을 통해 표시한다. 계약·세금·뱅킹 상태, 상품 가격과 판매 지역, 심사용 스크린샷·설명 및 첫 앱 버전에 4종 상품을 첨부하는 절차는 App Store Connect에서 완료한다. RevenueCat Apple 앱에 동일한 상품을 등록하고 RevenueCat이 요구하는 App Store Connect 인앱 구입 키(.p8), Key ID·Issuer ID 및 필요한 App Store 서버 알림 연동을 구성한다. 비밀 키·인증서·프로비저닝 파일은 이 저장소나 `EXPO_PUBLIC_*`에 넣지 않는다.

## Xcode Cloud

1. 같은 저장소·브랜치를 Apple 팀의 Xcode Cloud에 연결한다. 프로젝트는 `apps/mobile/ios/app.xcworkspace`를 사용하고 공유 스킴은 `SeniorClub`, 작업은 iOS Archive / Release를 선택한다. 지원되는 Xcode 이미지와 Cloud Managed Signing을 선택하고 App Store Connect 앱 레코드와 일치하는지 확인한다. 공유 스킴에는 네이티브 테스트 타깃이 없다.
2. 앱 연결을 로컬 Xcode에서 시작해야 하면 위 운영 입력값을 세션에 설정한 후 저장소에서 `node apps/mobile/ios/ci_scripts/prepare_release.cjs`를 실행한다. 이 스크립트는 공개 값만 담는 두 개의 무시된 로컬 설정을 생성한다. Release 타깃에서 등록 Bundle ID가 보이는지 확인하고 App Store Connect 앱을 연결한다. 로컬 설치가 필요할 때도 루트에서 `pnpm install --frozen-lockfile`, `apps/mobile/ios`에서 `pod install` 순서를 따른다.
3. Cloud 워크플로 환경에도 위 8개 값을 넣는다. `ci_post_clone.sh`는 Node 24/26과 pnpm 9.14.2를 사용한다. CocoaPods는 `Podfile.lock`에 기록된 정확한 버전으로 `--deployment`를 실행한다. Cloud에 설치된 버전이 다르면 해당 버전의 gem을 별도 디렉터리에 설치한다. 빌드 번호는 선택적 `SENIOR_CLUB_IOS_BUILD_NUMBER`, Cloud의 `CI_BUILD_NUMBER`, 로컬 `app.json`의 iOS build number 순으로 정한다. 시작 조건은 `main` 변경으로 설정하고 이미 업로드한 빌드 번호와 중복되지 않는지 확인한다.
4. 빌드 단계는 실제 Bundle ID와 AdMob App ID가 CLI 설정과 다르면 Archive를 중단한다. Cloud는 Archive의 plist 및 JS 번들도 점검한다. 먼저 TestFlight 내부 테스트로 검증한다. Archive 성공과 TestFlight 배포는 앱·IAP 심사 제출을 뜻하지 않는다.

Expo SDK 58의 사전 빌드 `ExpoModulesCore` podspec에는 체크아웃 절대 경로가 들어간다. iOS autolinking에서 `ExpoModulesCore`와 `ExpoModulesWorklets`를 함께 소스로 빌드해, 경로 의존 체크섬과 두 모듈을 혼용할 때의 Swift 링크 오류를 방지한다. 일부 의존 Expo 모듈도 자동으로 소스 빌드되며 React Native의 사전 빌드 설정은 유지된다. Expo를 업데이트할 때는 서로 다른 체크아웃 경로에서 `pod install --deployment`와 기기용 Release 링크를 확인한다.

Expo는 Debug에만 iOS 전용 Google 테스트 광고 설정과 로컬 전용 Bundle ID를 제공한다. Debug에서도 배너 요청은 광고 제거 상품의 비소유 및 UMP 허용을 확인한 뒤에만 한다. StoreKit 테스트 환경과 별도 SKU가 없으면 배너와 결제가 보이지 않는 것이 정상이다. 테스트 광고 단위와 개발용 Bundle ID는 Release에 들어갈 수 없다. Xcode Cloud가 사용하는 iOS 프로젝트는 추적 대상이므로 `expo prebuild --clean`으로 덮어쓰지 않는다. 새 Expo 버전에서 재생성이 필요하면 별도 생성물을 대조해 네이티브 변경, 공유 스킴 및 Cloud 훅을 유지한다. Android prebuild는 기존 방식이다.

## 광고, 구매, 개인정보 검증

- **광고** — iOS는 UMP가 허용하고 Mobile Ads SDK 초기화가 끝난 다음 홈 배너를 비개인화 모드로 요청한다. 이 구현은 ATT를 요청하지 않으며 IDFA 접근·리타게팅·추적 목적 SDK 설정과 IDFA 메시지를 운영에서도 켜지 않는다. AdMob의 iOS UMP 메시지와 광고 개인정보 옵션, SKAdNetwork 및 개인정보 매니페스트를 실빌드와 대조한다. 광고 ID를 등록한 것만으로 광고가 재생되지는 않는다. TestFlight에서는 등록한 테스트 기기로 로드와 개인정보 옵션 변경, 비소유 상태와 구매 뒤 광고 제거를 확인한다. 실제 광고를 클릭하지 않는다. App Store 개발자 웹사이트에서 현재 `https://toris.kr/app-ads.txt` 판매자 파일로 연결되는지, 실제 iOS AdMob 게시자 ID와 일치하는지 확인한다. 게시자 계정이 다르면 앱/배너 ID뿐 아니라 판매자 파일도 확인한다. [Google iOS SDK 설정](https://developers.google.com/admob/ios/quick-start)
- **구매** — StoreKit 2의 현재 권한이 소유 기준이다. 구매를 승인받으면 로컬에는 Apple 거래 ID만 저장한다. 확인된 미완료 거래와 상품이 일치할 때만 앱이 `finishTransaction`을 호출하며 결제 완료와 마감은 RevenueCat 응답에 의존하지 않는다. RevenueCat은 `MY_APP` / StoreKit 2로 설정하고 미완료 신규 거래를 마감 전에 관측한다. 명시적 복원 버튼만 `AppStore.sync`를 부르며 이후 현재 권한을 다시 확인한다. 앱 시작 시 계정 인증을 요구하지 않는다. 구매 취소·대기·승인, 가격, 중복 구매 방지, 4종의 실제 복원, 앱 재실행·오프라인·환불, 구매 후 광고가 사라지는 동작을 iPhone의 Apple Sandbox/TestFlight에서 확인한다. 같은 Apple 계정의 복원만 지원하고 Android 구매를 iOS로 이전하지 않는다.
- **개인정보와 심사** — iOS 출시에서는 Firebase Analytics SDK의 네이티브 연결과 설정 UI를 제외한다. 공개 개인정보 처리방침에 Apple 결제·복원, 광고·동의 및 RevenueCat 처리 내용을 추가한다. App Privacy 응답은 비개인화 플래그 하나를 근거로 작성하지 않고 실제 광고 SDK·RevenueCat 수집, 연결·추적 및 UMP 운영 설정을 확인한 후 입력한다. App Review에는 명인전당의 플러스와 청솔 공방 구매·복원 위치를 남긴다. 광고 게재, 실제 구매/복원, TestFlight 업로드, 심사 제출 및 공개 여부를 별도로 기록한다.

서명 Archive, TestFlight 및 실기기 검증은 별도로 완료해야 한다.
