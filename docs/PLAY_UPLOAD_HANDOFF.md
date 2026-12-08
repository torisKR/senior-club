# Play Console 업로드 인수 문서

이 문서는 Android 게임 `com.toris.seniorclub`의 현재 스크린샷 증거와 배포 절차를 설명한다. 실제 검토·서명·제출 여부는 각 실행의 결과로 확인한다.

## 소스 고정 후 screenshot evidence 전달

`capture.commit`을 Git 안의 manifest에 쓰고 다시 commit하는 방식은 사용하지 않는다. 모든 release
mode는 고정한 소스 SHA의 **별도 Actions artifact**를 받아 검증한다. `binary_update=true`도 같은
전달 helper와 전체 production preflight를 반드시 통과한다. 이전의 등록정보 유지 옵션은
screenshot 증거 생략 옵션이 아니다.

발급 계약은 코드에 고정돼 있고 dispatch 입력으로 바꿀 수 없다.

| 항목 | 필수 값 |
| --- | --- |
| 저장소 | `torisKR/senior-club`, issuer/consumer와 head repository의 numeric ID도 일치 |
| 신뢰할 발급 workflow | `.github/workflows/android-play-screenshot-evidence.yml` |
| 발급 실행 | `main`, `workflow_dispatch`, 동일한 full lowercase `head_sha`, 첫 attempt, completed/success |
| 발급자 | dispatch sender·actor·triggering actor·Release 작성자·asset 업로더가 동일한 GitHub `User`, PR/fork 실행 거절 |
| artifact 이름 | `android-play-final-screenshots-<full source SHA>` |
| artifact | 같은 run/repository/head SHA의 유일한 미만료 artifact, GitHub SHA-256 digest 필수 |
| release 입력 | `screenshot_evidence_run_id`만 제공. repository/ref/workflow/artifact-name override 없음 |
| receiver 권한 | `contents: read`, `actions: read`; storage redirect에 GitHub token 전달하지 않음 |

발급 workflow와 `issue-play-screenshot-evidence.py`도 구현했다. 사람이 검토한 ZIP을 같은 저장소의
고정 SHA 전용 **published prerelease asset**으로 올리면 발급 workflow가 입력을 검증해 위 Actions
artifact를 만든다. Release/asset 생성·업로드는 사람이 자신의 기존 계정으로 수행한다. workflow
token은 읽기 전용이며 Release를 만들거나 credential을 생성하지 않는다. Draft release 조회에 더
높은 접근 권한을 요구하는 경로를 피하기 위해 published prerelease만 받는다. 공개 저장소에서는
이 입력도 공개되므로, 개인정보를 제거하고 사용권을 확인한 screenshot만 업로드한다.
접근 조건은 [GitHub Release API](https://docs.github.com/en/rest/releases/releases)와
[Release asset API](https://docs.github.com/en/rest/releases/assets)의 공식 계약을 기준으로 한다.

이 문서는 계약과 실행 방법이며 실제 수동 검토, artifact 발급 또는 hosted run의 완료 기록이
아니다. 증거가 없거나 review가 없으면 실패한다. 실제 캡처·발급·출시에는 해당 workflow와
helper가 포함된 최종 main commit의 full SHA를 사용하고 각 실행 결과를 별도로 확인한다.

발급 입력은 `source_sha`, numeric `release_id`/`release_asset_id`, 원본 ZIP의 `zip_sha256`, 사람이
직접 지정하는 `manual_review`, 선택적인 `production_intent`와 `production_baseline_version_code`다. `manual_review`의 기본값은 false다. helper는 GitHub dispatch
event에 기록된 원본 입력과 sender를 확인하고 환경 입력과 일치시킨다. 단순히 env에서 `true`를
만들어 전달하는 것으로는 통과하지 않는다. GitHub가 해당 저장소의 workflow dispatch 및 Release
업로드 권한을 가진 계정의 실행을 허용한다는 경계를 사용하며, 같은 계정의 `User` ID/login을 API로
다시 확인한다. 프로그램은 manifest의 attestations를 만들거나 보정하지 않는다. 실제 시각적
검토를 자동 판정하거나 GitHub 계정이 사람이 직접 클릭했는지를 증명하는 기능은 아니다.

입력 tag는 `android-play-screenshot-input-<SHA>`, asset 이름은 `reviewed-screenshots-<SHA>.zip`으로
고정한다. Release의 target_commitish와 lightweight tag의 commit이 모두 해당 SHA여야 한다.
immutable 입력은 **release ID + asset ID + 사람이 고정한 ZIP SHA-256**으로 지정하며, GitHub
asset digest와 다운로드 bytes도 일치해야 한다. Release의 서버 측 immutable 설정에 의존하지
않는다. 같은 이름을 삭제·재업로드하면 asset ID가 달라져 기존 입력은 실패한다. 다운로드 중
tag/source·asset metadata·release membership·run attempt 변경도 거절한다. 임의 URL, 저장소,
tag/ref, workflow 또는 artifact 이름을 입력하는 옵션은 없다.

발급 artifact ZIP의 루트는 다음처럼 구성한다. screenshot manifest와 PNG를 Git에 다시 commit하지
않는다. `manifest.example.json`의 상대 경로를 그대로 복사하지 말고 ZIP 루트를 기준으로 맞춘다.

```text
manifest.json
assets/
  phone-01-home.png
  ...
  tablet-7-01-home.png
  ...
  tablet-10-01-home.png
  ...
```

[`manifest.example.json`](../apps/mobile/store-listing/screenshots/manifest.example.json)을 참고하되
예시를 실제 증거로 사용하지 않는다. schemaVersion 1을 유지한다. `assetRoot`는 `assets` 같은 manifest 하위 상대 디렉터리이고,
각 `sets[].files[].path`도 `assets/...png`다. `app.version`은 release의 app.json 값과 같아야 하며
`capture.commit`은 release SHA 전체 40자리와 같아야 한다. 실제 캡처 APK 파일명·SHA와 캡처 환경을
기록하고, 모든 PNG의 `sha256`을 넣는다. 기존 6개 수동 검토 항목은 **검토한 사람만** 실제 결과에
따라 설정한다. helper는 이를 읽고 검증하며 생성·수정하지 않는다. APK 해시의 실제 캡처 이력과
화면 사용권·개인정보·기능 도달 여부는 발급자의 수동 확인 책임이며 문자열 검사를 그 증명으로
대체하지 않는다.

strict validator의 캡처 조건은 `ko-KR`, `Asia/Seoul`, light, 글자 배율 1, 애니메이션 비활성이다.
세트는 세로 9:16이며 짧은 변 1080px 이상, 긴 변 3840px 이하의 8-bit RGB PNG를 요구한다.
각 PNG는 8 MiB 이하여야 한다.
실제 검토자가 `capturedFromFinalUi`, `noOldBrandOrDemoCopy`, `noPersonalData`,
`reviewerCanReachShownFeatures`, `contentRightsCleared`, `statusBarSanitized`를 각각 확인한다.
캡처 기기의 사용자 데이터와 설정을 보존하고, QA APK와 Play 업로드용 AAB의 서명을 혼동하지 않는다.

producer와 receiver는 같은 archive 검사와 실제 Node strict validator를 사용한다. producer는
원본 manifest/PNG bytes만 발급하고, dispatch review 입력·human ID·release/asset ID·ZIP/manifest
digest의 receipt를 별도 `android-play-screenshot-review-<SHA>` artifact에 보존한다. 이 receipt는
screenshot artifact payload에 섞이지 않으며, review 값은 검증한 원본 입력을 기록한 것이다.

receiver는 API의 issuer workflow ID/path, 저장소 ID, run/ref/event/head SHA와 archive digest를 먼저
확인한다. 다운로드 중 rerun/expiry/교체도 거절한다. ZIP은 새 RUNNER_TEMP 디렉터리에만 풀고
traversal, symlink, 특수 파일, 숨김 경로, 중복 경로, 미선언 payload와 크기 초과를 거절한다. manifest 및 PNG
해시와 수동 확인 항목 검증 후 **기존 `validate-play-screenshots.mjs`**를 실행한다. 휴대전화 5~6장,
태블릿 각 4~8장, RGB/CRC/크기 등 기존 strict 조건도 그대로 적용된다.

release는 receiver가 출력한 manifest 경로를 전체 `release:android:preflight`에 전달한다. 이후
release evidence에 원본 manifest+assetRoot를 `reviewed-screenshots/`로 보존하고, issuer run/artifact
ID·digest와 manifest digest를 보존한다. 오래된 Git manifest나 최신 artifact로 대체하는 fallback은 없다.

로컬 계약 회귀 검사 (네트워크·Play API·실제 캡처/승인 생성 없음):

```bash
python3 -B -m unittest discover -s .github/scripts -p 'test_play_screenshot_*.py' -v
node --test apps/mobile/scripts/android-play-production-workflow.test.mjs
actionlint .github/workflows/deploy-main.yml .github/workflows/android-play-{qa,screenshot-evidence,production,internal}.yml
```

### 캡처에서 자동 재개까지

1. 최신 main **push**의 `Deploy main` run이 첫 attempt에서 성공해야 한다. 그 run의
   `android-play-qa-<SHA>` artifact에서 `senior-club-qa.apk`와 `capture-source.json`을 받는다
   (14일 보존). summary의 `WAITING_EVIDENCE`는 Play를 호출했다는 뜻이 아니다.
2. APK SHA-256을 `capture-source.json`과 대조하고, Play 앱을 덮어쓰지 않는 별도 QA 기기에
   설치해 캡처한다. `capture.commit`, 앱 버전, `capture.artifactFile`/해시와 `capture.buildProfile`은
   실제 캡처 APK에 맞춘다. QA APK의 profile 표기는 `preview`다. 증거 준비가 APK·PNG에 대한 사람의
   확인을 대신하지 않는다. QA APK로 구매·Firebase 등 라이브 서비스 동작을 검증하지 않는다.
3. 아래 명령으로 원본 ZIP을 발급한다. `production_intent=evidence-only`(기본값)는 증거만 남긴다.
   정식 자동 배포는 Play Console의 **기존 프로덕션 공개 버전, 대기 중 변경·심사, 관리형 게시**를
   직접 확인한 검토자가 `production_intent=completed`와 확인한 단일
   `production_baseline_version_code`를 함께 선택한다. 대기 중이거나 덮을 상태가 모호하면
   `completed`를 선택하지 않는다. `draft` + baseline은 나중에 명시적으로 제출할 수 있는
   프로덕션 초안만 승인하며 자동 재개하지 않는다.

아래 placeholder는 실제 경로/ID로 바꾼다. 테스트의 synthetic PNG/manifest는 출시 증거가 아니다.
캡처·발급·재개 사이에 main이 바뀌면 새 SHA로 다시 준비한다.

같은 **검토자 본인**이 기존 GitHub 계정으로 다음을 수행한다. 실제 화면 검토와 고정된 입력 준비를
마친 뒤 실행하며, 프로그램이 대신 수동 검토 사실을 만들어 넣지 않는다.

```bash
set -euo pipefail
release_source_sha="$(git rev-parse HEAD)"
git diff --quiet HEAD --
test "$release_source_sha" = "$(gh api repos/torisKR/senior-club/git/ref/heads/main --jq '.object.sha')"
reviewed_directory='<absolute reviewed directory outside Git>'
screenshot_zip="${reviewed_directory}/../reviewed-screenshots-${release_source_sha}.zip"
test ! -e "$screenshot_zip"
(cd "$reviewed_directory" && zip -X -r "$screenshot_zip" manifest.json assets)
screenshot_zip_sha256="$(shasum -a 256 "$screenshot_zip" | cut -d ' ' -f 1)"
screenshot_tag="android-play-screenshot-input-${release_source_sha}"

gh release create "$screenshot_tag" "$screenshot_zip" \
  --repo torisKR/senior-club --target "$release_source_sha" \
  --prerelease --latest=false --title "Android screenshot input ${release_source_sha}" \
  --notes 'Screenshot evidence input; no app binary or Play delivery.'

gh api "repos/torisKR/senior-club/releases/tags/${screenshot_tag}" \
  --jq '{id,tag_name,target_commitish,assets:[.assets[] | {id,name,digest,uploaderId:.uploader.id}]}'
```

위 metadata에서 exact Release/asset ID와 digest를 확인한다. 같은 이름의 asset을 overwrite하거나
다른 사람의 입력으로 교체하지 않는다. 검토를 실제로 마친 사람만 다음의 `manual_review=true`를
명시적으로 선택한다. producer는 이 입력을 event에서 재검증하며 기본 false를 승격하지 않는다.

```bash
screenshot_release_id='<verified positive release ID>'
screenshot_asset_id='<verified positive asset ID>'
gh workflow run android-play-screenshot-evidence.yml \
  --repo torisKR/senior-club --ref main \
  -f source_sha="$release_source_sha" \
  -f release_id="$screenshot_release_id" -f release_asset_id="$screenshot_asset_id" \
  -f zip_sha256="$screenshot_zip_sha256" -f manual_review=true
```

위 명령은 증거만 발급한다. 전체 프로덕션 업데이트 권한이 있고 Play 상태까지 직접 확인한 경우에만
**같은 발급 명령**에 `-f production_intent=completed`와
`-f production_baseline_version_code=<직접 확인한 양의 정수>`를 추가한다. 다시 Deploy를 누르지
않는다. 새 `Deploy main` resume run이 issuer 완료 이벤트와 API를 대조한 다음, **동일 저장소,
동일 SHA, main push, Deploy main의 workflow ID/path, 첫 attempt, 성공**이 모두 일치하는
유일한 push run을 확인한다. 단독 `CI` run이나 다른 실행 성공은 인정하지 않는다. 이 확인과
스크린샷 수신은 Play 키 사용 전에 이루어진다. 프로덕션 환경의 기존 승인 규칙은 적용된다.

발급 직후 CI/QA가 진행 중이면 자동 재개는 차단되며 자동 재시도하지 않는다. 정확한 push run이
첫 attempt에 성공하고 main도 그대로라면 사람이 원본 ZIP과 Console 상태를 재확인한 뒤 **발급
workflow를 새로 실행**한다. 실패/취소/재실행된 push run은 새 main SHA가 필요하다. 증거
artifact 만료 시에도 기존 캡처나 발급을 임의로 대체하지 않는다. main이 같고 정확한 APK와 원본
ZIP, Play 승인 상태를 다시 확인할 수 있으면 새 issuer run으로 발급할 수 있다.

아래는 exact issuer ID를 사용하는 수동 **서명 AAB 빌드만**의 예시다. 버전 번호는
`apps/mobile/app.json`에서 가져오며 Play가 그 번호를 받아들인다는 의미는 아니다.
`submit_to_play=false`는 Play 서비스 계정, Play API, Play edit를 사용하지 않는다.

```bash
screenshot_issuer_run_id='<verified positive issuer run ID>'
gh workflow run android-play-production.yml \
  --repo torisKR/senior-club --ref main \
  -f screenshot_evidence_run_id="$screenshot_issuer_run_id" \
  -f binary_update=false -f submit_to_play=false
```

### 실패·중복 처리

| Summary | 다음 행동 |
| --- | --- |
| `WAITING_EVIDENCE` | 같은 SHA의 QA APK로 실제 캡처와 발급을 준비한다 |
| `STALE_EVIDENCE` / `RELEASE_BLOCKED` | 현재 main, 첫 push attempt의 결과, issuer ID/만료 상태를 확인한다 |
| `SIGNED_BUILD_ONLY` | Play 변경 없음. AAB 검증과 스토어 업로드를 구분한다 |
| `FRESH_RUN_REQUIRED` | Actions의 Re-run을 누르지 않는다. 이전 업로드가 없음을 확인한 뒤 새 실행을 판단한다 |
| `RECONCILE_PLAY` | 자동 재업로드 금지. 해당 track/SHA의 `android-play-upload-intent-<track>-<SHA>` 및 AAB digest/versionCode와 Play의 트랙·App Bundle Explorer·게시 개요를 대조한다 |
| `PLAY_TRACK_VERIFIED` | Publisher API read-back 완료. 실제 심사 상태, 관리형 게시, 공개 버전은 Console에서 확인한다 |

요청 직전에 90일 보존되는 upload intent를 생성하고, production/internal을 같은 동시성 그룹에서
직렬화한다. 기존 intent가 있으면 실패하며 삭제하거나 덮어쓰지 않는다. 기한 만료, run 삭제,
외부 Console 작업은 Actions 기록의 범위를 벗어난다. 자동화가 상태를 확인할 수 없는 과거 시도는
항상 Play 표시와 대조하고, 새 versionCode를 찾아 같은 SHA를 반복 업로드하지 않는다. Push와 Play
commit은 서로 다른 시스템이라 두 작업 사이를 원자적으로 잠글 수 없으며, commit 직전에도 main을
재확인한다.

이전 인수 문서의 기록은 `git show c20a031:docs/PLAY_UPLOAD_HANDOFF.md`에서 찾을 수 있다.
