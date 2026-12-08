"""Direct Android Publisher delivery. Never log credentials or API bodies."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile

PACKAGE = 'com.toris.seniorclub'
API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + PACKAGE
UPLOAD = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/' + PACKAGE
ANDROID = '{http://schemas.android.com/apk/res/android}'
POLICY_SOURCE = Path(__file__).resolve().parent.parent / 'src/config/public-policy-url.js'
AUTHORIZATION = Path(__file__).resolve().parents[3] / '.github/scripts/authorize-play-resume.py'
JS_BUNDLE_PATH = 'base/assets/index.android.bundle'
REQUIRED = ['ANDROID_UPLOAD_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS',
            'ANDROID_KEY_PASSWORD', 'ANDROID_UPLOAD_CERT_SHA256']


def require_signing(env):
    missing = [name for name in REQUIRED if not env.get(name)]
    if missing:
        raise ValueError('Missing signing secrets: ' + ', '.join(missing))
    if len(env['ANDROID_UPLOAD_CERT_SHA256']) != 64 or any(c not in '0123456789abcdefABCDEF' for c in env['ANDROID_UPLOAD_CERT_SHA256']):
        raise ValueError('ANDROID_UPLOAD_CERT_SHA256 must be 64 hexadecimal characters')


def next_code(codes, now):
    # Seconds since 2020: monotonic across workflows, bounded below by Play history.
    code = max(int(now) - 1577836800, max([0] + [int(c) for c in codes]) + 1)
    if not 1 <= code <= 2100000000:
        raise ValueError('Android versionCode exhausted')
    return code


def policy(track, status):
    if (track, status) not in [('internal', 'draft'), ('production', 'draft'), ('production', 'completed')]:
        raise ValueError('Unsupported release policy')


def command(args):
    result = subprocess.run(args, capture_output=True)
    if result.returncode:
        raise ValueError('Release tool failed: ' + args[0])
    return result.stdout


class Play:
    def __init__(self):
        key = json.loads(Path('/tmp/senior-club-play-service-account.json').read_text())
        if key.get('type') != 'service_account' or key.get('client_email') != 'toris-play-uploader@toris-play-uploader.iam.gserviceaccount.com':
            raise ValueError('Unexpected Play service account')
        def enc(value):
            return base64.urlsafe_b64encode(json.dumps(value, separators=(',', ':')).encode()).rstrip(b'=')
        now = int(time.time())
        payload = enc({'alg': 'RS256', 'typ': 'JWT'}) + b'.' + enc({
            'iss': key['client_email'], 'scope': 'https://www.googleapis.com/auth/androidpublisher',
            'aud': 'https://oauth2.googleapis.com/token', 'iat': now, 'exp': now + 3600})
        keypath = Path(os.environ['RUNNER_TEMP']) / 'play-jwt.pem'
        try:
            keypath.write_text(key['private_key']); keypath.chmod(0o600)
            result = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', str(keypath)], input=payload, capture_output=True, check=True)
        finally:
            keypath.unlink(missing_ok=True)
        jwt = payload + b'.' + base64.urlsafe_b64encode(result.stdout).rstrip(b'=')
        body = b'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt
        self.token = ''
        self.token = self.request('POST', 'https://oauth2.googleapis.com/token', body, 'application/x-www-form-urlencoded')['access_token']

    def request(self, method, url, data=None, content_type='application/json'):
        if data is not None and not isinstance(data, bytes):
            data = json.dumps(data).encode()
        headers = {'Content-Type': content_type}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=300) as response:
                raw = response.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as error:
            raise ValueError(f'Play API HTTP {error.code}; reconcile provider state before another upload') from None

    def codes(self, edit):
        root = API + '/edits/' + edit
        tracks = self.request('GET', root + '/tracks').get('tracks', [])
        codes = [c for t in tracks for r in t.get('releases', []) for c in r.get('versionCodes', [])]
        for endpoint, field in [('bundles', 'bundles'), ('apks', 'apks')]:
            codes.extend(x['versionCode'] for x in self.request('GET', root + '/' + endpoint).get(field, []))
        return codes

    def track(self, edit, track):
        result = self.request('GET', f'{API}/edits/{edit}/tracks/{track}')
        releases = result.get('releases', [])
        if result.get('track') != track or not isinstance(releases, list):
            raise ValueError('RECONCILE_PLAY: track state unavailable')
        return releases


def validate_manifest(xml, code, version):
    # Input is bundletool output from our local build, not arbitrary XML; reject DTDs too.
    if b'<!DOCTYPE' in xml or b'<!ENTITY' in xml:
        raise ValueError('DTD/entity forbidden in manifest')
    root = ET.fromstring(xml)
    if root.get('package') != PACKAGE or root.get(ANDROID + 'versionCode') != str(code) or root.get(ANDROID + 'versionName') != version:
        raise ValueError('AAB package/version mismatch')
    sdk = root.find('uses-sdk')
    if sdk is None or int(sdk.get(ANDROID + 'targetSdkVersion', '0')) < 36:
        raise ValueError('AAB target SDK must be at least 36')
    app = root.find('application')
    if app is None or app.get(ANDROID + 'debuggable') == 'true' or app.get(ANDROID + 'allowBackup') != 'false' or app.get(ANDROID + 'usesCleartextTraffic') == 'true':
        raise ValueError('Unsafe merged application manifest')
    blocked = json.loads(Path('app.json').read_text())['expo']['android']['blockedPermissions']
    if any(p.get(ANDROID + 'name') in blocked for p in root.findall('uses-permission')):
        raise ValueError('Blocked permission in merged AAB')
    metadata = {m.get(ANDROID + 'name'): m.get(ANDROID + 'value') for m in app.findall('meta-data')}
    if metadata.get('com.google.android.gms.ads.DELAY_APP_MEASUREMENT_INIT') != 'true':
        raise ValueError('Ad measurement consent gate missing')


def validate_bundle_policy(aab):
    # Use the same exported constant as the app and public endpoint gate.
    policy_url = command([
        'node', '-e', 'process.stdout.write(require(process.argv[1]).PRIVACY_POLICY_URL)',
        str(POLICY_SOURCE),
    ]).decode('utf-8')
    url = urllib.parse.urlsplit(policy_url)
    if (url.scheme != 'https' or url.netloc != 'plume-mine-90a.notion.site' or
            not re.fullmatch(r'/[0-9a-f]{32}', url.path) or url.query or url.fragment):
        raise ValueError('Invalid game privacy policy URL')
    with zipfile.ZipFile(aab) as archive:
        if archive.namelist().count(JS_BUNDLE_PATH) != 1:
            raise ValueError('Exact AAB must contain one base JS bundle')
        bundle = archive.read(JS_BUNDLE_PATH)
    if policy_url.encode('utf-8') not in bundle:
        raise ValueError('Privacy policy URL absent from actual AAB JS bundle')
    return policy_url


def validate():
    evidence = Path(os.environ['EVIDENCE_DIR'])
    aab = evidence / 'app-release.aab'
    if not aab.is_file() or not aab.stat().st_size:
        raise ValueError('Missing exact AAB')
    jar = os.environ['BUNDLETOOL_JAR']
    command(['java', '-jar', jar, 'validate', '--bundle=' + str(aab)])
    xml = command(['java', '-jar', jar, 'dump', 'manifest', '--bundle=' + str(aab), '--module=base'])
    version = json.loads(Path('app.json').read_text())['expo']['version']
    validate_manifest(xml, os.environ['ANDROID_VERSION_CODE'], version)
    # jarsigner verifies every entry; reject unsigned entries and disabled/broken signatures.
    report = command(['jarsigner', '-verify', '-verbose', '-certs', str(aab)]).decode()
    if 'jar verified.' not in report or 'unsigned entries' in report or 'treated as unsigned' in report:
        raise ValueError('AAB signature verification failed')
    cert = command(['keytool', '-printcert', '-rfc', '-jarfile', str(aab)]).decode()
    import ssl
    der = ssl.PEM_cert_to_DER_cert(cert[cert.index('-----BEGIN CERTIFICATE-----'):cert.index('-----END CERTIFICATE-----') + len('-----END CERTIFICATE-----')])
    fingerprint = hashlib.sha256(der).hexdigest()
    if fingerprint != os.environ['ANDROID_UPLOAD_CERT_SHA256'].lower():
        raise ValueError('AAB upload signing identity mismatch')
    policy_url = validate_bundle_policy(aab)
    record = {'package': PACKAGE, 'versionCode': int(os.environ['ANDROID_VERSION_CODE']), 'versionName': version,
              'sha256': hashlib.sha256(aab.read_bytes()).hexdigest(), 'certificateSha256': fingerprint,
              'privacyPolicyUrl': policy_url, 'commit': os.environ['GITHUB_SHA'], 'runId': os.environ['GITHUB_RUN_ID']}
    (evidence / 'validated-build.json').write_text(json.dumps(record, indent=2) + '\n')
    (evidence / 'merged-manifest.xml').write_bytes(xml)
    print('PASS exact signed AAB package, version, consent, privacy policy URL and certificate')


def release_name(sha):
    if not re.fullmatch(r'[0-9a-f]{40}', sha or ''):
        raise ValueError('Expected full release source SHA')
    # TrackRelease.name is limited to 50 characters; keep the full 40-char SHA.
    return 'sc-' + sha


def preserved_releases(current, track, baseline, name):
    # PUT replaces the entire releases array. Only a known single completed
    # production release can be superseded, never an active rollout or draft.
    for release in current:
        if not isinstance(release, dict):
            raise ValueError('RECONCILE_PLAY: invalid track release')
        if release.get('name') == name:
            raise ValueError('RECONCILE_PLAY: this source SHA already has a Play release')
        codes = release.get('versionCodes')
        if (release.get('status') != 'completed' or 'userFraction' in release
                or not isinstance(codes, list) or not codes
                or any(not isinstance(c, str) or not re.fullmatch(r'[1-9][0-9]{0,9}', c)
                       or int(c) > 2100000000 for c in codes)):
            raise ValueError('RECONCILE_PLAY: a draft, staged, halted or unrecognized release is present')
    if track == 'production' and (len(current) != 1 or current[0]['versionCodes'] != [baseline]):
        raise ValueError('RECONCILE_PLAY: production does not match the human-reviewed completed baseline')
    return current


def track_equal(actual, expected):
    # Publisher may reorder releases/version codes or insert the optional
    # default priority. Do not ignore any non-default release state.
    def normalized(releases):
        records = []
        for release in releases:
            record = dict(release)
            record['versionCodes'] = sorted(record['versionCodes'])
            if record.get('inAppUpdatePriority') == 0:
                record.pop('inAppUpdatePriority')
            records.append(json.dumps(record, sort_keys=True))
        return sorted(records)
    return normalized(actual) == normalized(expected)


def build_record(evidence):
    prior = json.loads((evidence / 'validated-build.json').read_text())
    if hashlib.sha256((evidence / 'app-release.aab').read_bytes()).hexdigest() != prior['sha256']:
        raise ValueError('Validated artifact changed; refusing upload')
    if (prior.get('commit') != os.environ['GITHUB_SHA'] or prior.get('runId') != os.environ['GITHUB_RUN_ID']
            or prior.get('versionCode') != int(os.environ['ANDROID_VERSION_CODE'])):
        raise ValueError('Validated artifact belongs to another source, run or versionCode')
    return prior


def intent(record, track, status):
    return dict(record, track=track, status=status, releaseName=release_name(record['commit']),
                issuerRunId=os.environ['SCREENSHOT_EVIDENCE_RUN_ID'],
                ciRunId=os.environ.get('CI_RUN_ID', ''), statusMeaning='upload intent only')


def append_summary(evidence):
    def read(name):
        file = evidence / name
        return json.loads(file.read_text()) if file.is_file() else {}
    build, intent_record, release = [read(name) for name in (
        'validated-build.json', 'upload-intent.json', 'play-release.json')]
    if release:
        state = 'PLAY_TRACK_VERIFIED'
        next_action = 'Verify pending changes, review, managed publishing and public availability in Play Console.'
    elif intent_record:
        state = 'RECONCILE_PLAY'
        next_action = 'Do not retry before checking Play track, App Bundle Explorer and the upload-intent receipt.'
    elif build and os.environ.get('SUBMIT_TO_PLAY') != 'true':
        state = 'SIGNED_BUILD_ONLY'
        next_action = 'No Play access. This source versionCode is not verified against Play history.'
    else:
        state = 'NO_BUNDLE_UPLOAD'
        next_action = 'Read the first failed step. Check for earlier upload intents before dispatching a fresh run.'
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as output:
        output.write(f"### {state}\n\nAndroid · `{os.environ['GITHUB_REPOSITORY']}` · "
                     f"source `{os.environ['GITHUB_SHA']}` · issuer `{os.environ.get('SCREENSHOT_EVIDENCE_RUN_ID', '')}`\n\n")
        if build:
            output.write(f"AAB versionCode `{build['versionCode']}` · SHA-256 `{build['sha256']}`\n\n")
        if intent_record:
            output.write(f"Requested track/status `{intent_record['track']}/{intent_record['status']}`\n\n")
        output.write(f"{next_action}\n")


def recheck_source():
    subprocess.run([sys.executable, '-B', str(AUTHORIZATION), 'current'], check=True)


def allocate_output(code):
    with open(os.environ['GITHUB_ENV'], 'a') as output:
        output.write(f'ANDROID_VERSION_CODE={code}\n')
    print(f'Allocated versionCode {code}')


def main(action):
    if action == 'summary':
        directory = os.environ.get('EVIDENCE_DIR')
        if directory:
            append_summary(Path(directory))
        return
    if os.environ.get('GITHUB_RUN_ATTEMPT') != '1':
        raise ValueError('Workflow reruns forbidden; reconcile unknown uploads and dispatch a fresh run')
    if action == 'check-signing':
        require_signing(os.environ)
        return
    if action == 'validate':
        validate()
        return
    if action == 'allocate' and os.environ.get('SUBMIT_TO_PLAY') != 'true':
        code = json.loads(Path('app.json').read_text())['expo']['android']['versionCode']
        if type(code) is not int or not 1 <= code <= 2100000000:
            raise ValueError('Invalid source versionCode for no-submit build')
        allocate_output(code)
        return
    if action in ('intent', 'upload'):
        if os.environ.get('SUBMIT_TO_PLAY') != 'true':
            raise ValueError('Explicit submit authorization required')
        evidence = Path(os.environ['EVIDENCE_DIR'])
        track, status = os.environ['PLAY_TRACK'], os.environ['PLAY_STATUS']
        policy(track, status)
        prior = build_record(evidence)
        expected_intent = intent(prior, track, status)
        marker = evidence / 'upload-intent.json'
        if action == 'intent':
            with marker.open('x') as output:
                json.dump(expected_intent, output, indent=2)
            return
        if json.loads(marker.read_text()) != expected_intent:
            raise ValueError('Upload intent does not match the exact validated AAB')
        validate()  # Revalidate the exact bytes immediately before network access.
        if build_record(evidence) != prior:
            raise ValueError('Exact AAB revalidation differs from the upload intent')
        recheck_source()
    elif action != 'allocate':
        raise ValueError('Unknown action')
    track, status = os.environ['PLAY_TRACK'], os.environ['PLAY_STATUS']
    policy(track, status)
    name = release_name(os.environ['GITHUB_SHA'])
    baseline = ''
    if track == 'production':
        proof = json.loads(Path(os.environ['VERIFIED_SCREENSHOT_PROVENANCE']).read_text())
        baseline = proof.get('productionBaselineVersionCode', '')
        if (proof.get('productionIntent') != status or proof.get('headSha') != os.environ['GITHUB_SHA']
                or not re.fullmatch(r'[1-9][0-9]{0,9}', baseline) or int(baseline) > 2100000000):
            raise ValueError('Missing human-reviewed production baseline')
    play = Play()
    edit = play.request('POST', API + '/edits', {})['id']
    root = API + '/edits/' + edit
    commit_attempted = False
    try:
        current = preserved_releases(play.track(edit, track), track, baseline, name)
        codes = play.codes(edit)
        if action == 'allocate':
            allocate_output(next_code(codes, time.time()))
            return
        code = prior['versionCode']
        if code <= max([0] + [int(c) for c in codes]):
            raise ValueError('versionCode no longer newer than Play; do not upload')
        data = (evidence / 'app-release.aab').read_bytes()
        if hashlib.sha256(data).hexdigest() != prior['sha256']:
            raise ValueError('Validated artifact changed; refusing upload')
        result = play.request('POST', UPLOAD + '/edits/' + edit + '/bundles?uploadType=media', data, 'application/octet-stream')
        if int(result['versionCode']) != code or result.get('sha256') != prior['sha256']:
            raise ValueError('RECONCILE_PLAY: Play returned different artifact identity')
        release = {'name': name, 'versionCodes': [str(code)], 'status': status}
        desired = (current if status == 'draft' else []) + [release]
        play.request('PUT', root + '/tracks/' + track, {'track': track, 'releases': desired})
        if not track_equal(play.track(edit, track), desired):
            raise ValueError('RECONCILE_PLAY: updated Play edit does not match the intended track state')
        play.request('POST', root + ':validate', {})
        recheck_source()
        # A lost commit response is ambiguous. Keep the durable upload marker
        # and do not delete or retry the edit after invoking the commit.
        commit_attempted = True
        play.request('POST', root + ':commit', {})
        verification = play.request('POST', API + '/edits', {})['id']
        try:
            actual = play.track(verification, track)
            if not track_equal(actual, desired):
                raise ValueError('RECONCILE_PLAY: committed track read-back mismatch')
            (evidence / 'play-release.json').write_text(json.dumps(
                dict(prior, track=track, status=status, releaseName=name), indent=2) + '\n')
        finally:
            play.request('DELETE', API + '/edits/' + verification)
        print('PASS Play committed exact artifact and release read-back verified')
    finally:
        if not commit_attempted:
            play.request('DELETE', root)


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except Exception as error:
        # Never print unexpected exception text: it can contain key material or API bodies.
        print('FAIL ' + (str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else type(error).__name__), file=sys.stderr)
        sys.exit(1)
