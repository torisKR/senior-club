"""Release authorization from the pinned repository. GitHub API reads only."""
import importlib.util
import os
from pathlib import Path
import sys

spec = importlib.util.spec_from_file_location("play_evidence", Path(__file__).with_name(
    "download-play-screenshot-evidence.py"))
evidence = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = evidence
spec.loader.exec_module(evidence)
require = evidence.require
BASE = f"/repos/{evidence.REPOSITORY}"


def latest_main(client):
    ref = client.get_json(f"{BASE}/git/ref/heads/main")
    obj = ref.get("object") or {}
    require(ref.get("ref") == "refs/heads/main" and obj.get("type") == "commit",
            "Latest main ref could not be verified")
    return obj.get("sha")


def require_latest_main(client, sha):
    require(latest_main(client) == sha, "STALE_EVIDENCE: latest main advanced; use the new main SHA")


def verify_ci(context, client, expected_id=None):
    workflow = client.get_json(f"{BASE}/actions/workflows/deploy-main.yml")
    workflow_id = workflow.get("id")
    require(type(workflow_id) is int and workflow_id > 0
            and workflow.get("path") == evidence.DEPLOY_WORKFLOW
            and workflow.get("state") == "active", "Designated main CI workflow identity mismatch")
    matches = client.get_json(f"{BASE}/actions/workflows/{workflow_id}/runs"
                              f"?branch=main&event=push&head_sha={context.sha}&per_page=100")
    runs = matches.get("workflow_runs") or []
    require(matches.get("total_count") == 1 and len(runs) == 1,
            "Exact main SHA needs one designated Deploy main push run; no alternate CI accepted")
    run_id = runs[0].get("id")
    require(type(run_id) is int and run_id > 0
            and run_id not in (context.consumer_run_id, context.evidence_run_id)
            and (expected_id is None or run_id == expected_id), "Designated CI run identity mismatch")
    run = client.get_json(f"{BASE}/actions/runs/{run_id}")
    require(run.get("id") == run_id and run.get("workflow_id") == workflow_id
            and run.get("path") == evidence.DEPLOY_WORKFLOW and run.get("run_attempt") == 1
            and run.get("head_branch") == "main" and run.get("head_sha") == context.sha
            and run.get("event") == "push" and run.get("pull_requests") == []
            and run.get("status") == "completed" and run.get("conclusion") == "success",
            "Designated exact-main CI and QA must succeed on their first attempt")
    for key in ("repository", "head_repository"):
        repo = run.get(key) or {}
        require(repo.get("id") == context.repository_id and repo.get("full_name") == evidence.REPOSITORY,
                "Designated CI repository mismatch")
    return run_id


def marker_name(sha, track):
    require(track in ("production", "internal"), "Invalid Play track")
    return f"android-play-upload-intent-{track}-{sha}"


def require_no_marker(context, client, track):
    name = marker_name(context.sha, track)
    result = client.get_json(f"{BASE}/actions/artifacts?name={name}&per_page=1")
    # Treat duplicates, expired markers still returned by GitHub, and missing
    # counts as unsafe. Never delete or overwrite a prior upload intent here.
    require(result.get("total_count") == 0 and result.get("artifacts") == [],
            "RECONCILE_PLAY: a prior upload intent exists or could not be ruled out")


def validate_consumer(context, env):
    if env["GITHUB_EVENT_NAME"] == "workflow_dispatch":
        require(env.get("GITHUB_WORKFLOW_REF") in {
            f"{evidence.REPOSITORY}/.github/workflows/{name}@refs/heads/main"
            for name in ("android-play-production.yml", "android-play-internal.yml", "deploy-main.yml")
        } and env.get("GITHUB_WORKFLOW_SHA") == context.sha, "Untrusted manual workflow ref or SHA")


def summary(message):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
        output.write(message + "\n")


def main(action):
    event = evidence.read_event(os.environ)
    context = evidence.Context.from_environment(os.environ, event)
    validate_consumer(context, os.environ)
    client = evidence.GitHub(os.environ.get("GITHUB_TOKEN"))
    evidence.verify_checkout(context.sha)
    if action == "authorize":
        require(event is not None, "Automatic resume requires the issuer completion event")
        run = evidence.issuer(context, client, event)
        if latest_main(client) != context.sha:
            summary(f"### STALE_EVIDENCE\n\nSource `{context.sha}` is no longer main. Prepare new evidence.")
            return
        intent, baseline, _ = evidence.review_receipt(context, client, run)
        if intent != "completed":
            summary(f"### NO_AUTO_RESUME\n\nIssuer {context.evidence_run_id} did not authorize a full production update.")
            return
        run_id = verify_ci(context, client)
        require_latest_main(client, context.sha)
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            output.write(f"issuer_run_id={context.evidence_run_id}\nci_run_id={run_id}\nbaseline={baseline}\n")
        summary(f"### AUTHORIZED\n\nSource `{context.sha}` · issuer {context.evidence_run_id} · "
                f"designated CI {run_id} · reviewed production versionCode {baseline}.")
    elif action in ("current", "before-allocation", "before-upload"):
        # Recheck trusted upstream identities when the production runner is ready,
        # not just when the workflow_run event arrived.
        evidence.issuer(context, client, event)
        if event is not None:
            verify_ci(context, client, evidence.identifier(os.environ.get("CI_RUN_ID", "")))
        if action != "current":
            require_no_marker(context, client, os.environ["PLAY_TRACK"])
        require_latest_main(client, context.sha)
    else:
        raise evidence.EvidenceError("Unknown authorization action")


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Exception as error:
        message = str(error) if isinstance(error, evidence.EvidenceError) else type(error).__name__
        state = next((name for name in ("STALE_EVIDENCE", "RECONCILE_PLAY")
                      if message.startswith(name)), "RELEASE_BLOCKED")
        summary(f"### {state}\n\n" + message)
        print("FAIL " + message, file=sys.stderr)
        sys.exit(1)
