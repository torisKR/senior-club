# Android 직접 릴리스

| 진입점 | 결과 | Play 변경 |
| --- | --- | --- |
| `main` push | [Deploy main](../.github/workflows/deploy-main.yml)이 기존 CI를 실행한 뒤 같은 SHA의 설치용 QA APK를 만든다 | Play API, 환경, 키를 사용하지 않는다 |
| 사람의 스크린샷 발급 (`evidence-only`, 기본값) | [issuer](../.github/workflows/android-play-screenshot-evidence.yml)가 검토 원본과 receipt를 보존한다 | 없음 |
| issuer의 `completed` 승인 | 같은 SHA의 첫 Deploy main push 성공과 최신 main을 확인하고 [production workflow](../.github/workflows/android-play-production.yml)를 자동 재개한다 | 확인한 프로덕션 baseline이 그대로일 때 전체 출시 요청 |
| manual production/Deploy main/internal (기본 제출 끔) | 같은 SHA 증거를 사용해 업로드 키로 서명한 AAB를 검증한다 | Play API에 접속하지 않는다. versionCode는 `apps/mobile/app.json` 값으로, 업로드 가능 번호라는 뜻이 아니다 |
| manual explicit upload | production은 승인한 `draft` 또는 `completed` intent와 일치해야 한다. internal은 internal draft만 만든다 | 트랙 상태 확인 후 해당 트랙만 변경 |

APK 설치·캡처, 증거 발급, 재시도 절차는 [Play 업로드 인수 문서](PLAY_UPLOAD_HANDOFF.md)에 있다.
QA APK는 작업 SHA의 Expo prebuild와 Gradle `assembleRelease`로 만든 독립 실행 빌드다. 템플릿
디버그 인증서와 동작하지 않는 Firebase fixture를 사용하므로 출시 서명·라이브 SDK 검증에는 쓰지
않는다. 같은 패키지가 Play 서명으로 이미 설치된 기기는 데이터 손실을 피하기 위해 그대로 두고
별도 QA 기기를 사용한다.

서명 AAB는 기존 업로드 키의 `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_UPLOAD_CERT_SHA256`과 Firebase Android
클라이언트의 `GOOGLE_SERVICES_JSON_BASE64`가 필요하다. Play 쓰기를 명시적으로 요청한 경우만 해당
환경의 앱 전용 `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`을 사용한다. 프로덕션 환경은 보호된
`main`에 한정한다. 기존 Environment 승인 조건은 그대로 적용된다.

제출 모드는 대상 트랙을 읽은 뒤 Play의 번들·APK·트랙 이력이 모두 반영된 새 versionCode를 할당한다.
빌드 후에는 패키지·버전·권한·광고 동의 설정·정책 URL·서명 및 업로드 인증서를 검증한다. 프로덕션
트랙은 사람이 승인한 단일 `completed` versionCode와 정확히 일치해야 한다. draft는 기존
completed 항목을 유지한 채 추가하고, completed는 일치한 안정 버전만 교체한다. draft·진행 중
롤아웃·중지된 롤아웃·여러 프로덕션 버전·읽기 실패는 자동으로 덮어쓰지 않는다. 기존 등록정보
변경을 추가하지 않는다.

라이브 업로드는 workflow 간 직렬화와 track/SHA 단위 intent artifact로 보호한다. API 응답
전후의 AAB 바이트, 버전, 트랙을 대조하며, 커밋이 요청된 뒤 결과가 모호해도 재전송하지 않는다.
Publisher API track read-back은 심사 제출, 승인, 관리형 게시 해제, 사용자에게 공개된 것을
증명하지 않는다. 이 상태는 Play Console에서 별도로 확인한다.
