import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from test_play_screenshot_evidence import SHA, CONTEXT, FixtureGitHub, archive, fixture
from test_play_screenshot_issuer import human_input, issuer

spec = importlib.util.spec_from_file_location("authorize_play_resume", Path(__file__).with_name(
    "authorize-play-resume.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
evidence = gate.evidence


class ResumeGitHub(FixtureGitHub):
    def __init__(self):
        manifest, files = fixture()
        super().__init__(archive(manifest, files))
        self.receipt = {"repository": evidence.REPOSITORY, "repositoryId": 101,
                        "headSha": SHA, "issuerRunId": 303, "issuerWorkflow": evidence.ISSUER_WORKFLOW,
                        "reviewerId": 505, "manualReviewInput": "true",
                        "approvalSource": "workflow_dispatch.inputs.manual_review",
                        "manifestSha256": hashlib.sha256(zipfile.ZipFile(io.BytesIO(self.raw)).read(
                            "manifest.json")).hexdigest(),
                        "productionIntent": "completed", "productionBaselineVersionCode": "99"}
        self.event = {"action": "completed", "repository": self.repo.copy(),
                      "workflow_run": copy.deepcopy(self.run), "workflow": self.workflow.copy()}
        self.event["workflow_run"].pop("triggering_actor")
        self.ci_run = copy.deepcopy(self.run)
        self.ci_run.update(id=808, workflow_id=909, path=evidence.DEPLOY_WORKFLOW, event="push")
        self.ci_matches = {"total_count": 1, "workflow_runs": [{"id": 808}]}
        self.ci_workflow = {"id": 909, "path": evidence.DEPLOY_WORKFLOW, "state": "active"}
        self.main = SHA
        self.markers = {"total_count": 0, "artifacts": []}

    def receipt_bytes(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as zipped:
            zipped.writestr("review.json", json.dumps(self.receipt))
        return out.getvalue()

    def get_json(self, path):
        root = gate.BASE
        for suffix, result in {
            "/git/ref/heads/main": {"ref": "refs/heads/main", "object": {"type": "commit", "sha": self.main}},
            "/actions/workflows/deploy-main.yml": self.ci_workflow,
            f"/actions/workflows/909/runs?branch=main&event=push&head_sha={SHA}&per_page=100": self.ci_matches,
            "/actions/runs/808": self.ci_run,
            f"/actions/artifacts?name={gate.marker_name(SHA, 'production')}&per_page=1": self.markers,
        }.items():
            if path == root + suffix:
                return copy.deepcopy(result)
        receipt_bytes = self.receipt_bytes()
        receipt_meta = dict(self.artifact, id=707, name=evidence.REVIEW_PREFIX + SHA,
                            size_in_bytes=len(receipt_bytes),
                            digest="sha256:" + hashlib.sha256(receipt_bytes).hexdigest())
        if path == root + "/actions/artifacts/707":
            return receipt_meta
        result = super().get_json(path)
        if path == root + "/actions/runs/303/artifacts?per_page=100&page=1":
            result["artifacts"].append(receipt_meta)
        return result

    def download(self, artifact_id):
        if artifact_id == 707:
            return self.receipt_bytes()
        return super().download(artifact_id)


def env():
    return {"GITHUB_REPOSITORY": evidence.REPOSITORY, "GITHUB_REPOSITORY_ID": "101",
            "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_run",
            "GITHUB_WORKFLOW_REF": f"{evidence.REPOSITORY}/{evidence.DEPLOY_WORKFLOW}@refs/heads/main",
            "GITHUB_WORKFLOW_SHA": SHA, "GITHUB_SHA": SHA, "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_RUN_ID": "202", "SCREENSHOT_EVIDENCE_RUN_ID": "303", "CI_RUN_ID": "808"}


class ResumeTests(unittest.TestCase):
    def authorize(self, fixture):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            event = root / "event.json"
            event.write_text(json.dumps(fixture.event))
            output, summary = root / "output", root / "summary"
            invocation = dict(env(), GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=str(summary),
                              GITHUB_EVENT_PATH=str(event))
            with patch.dict(os.environ, invocation, clear=True), \
                    patch.object(evidence, "verify_checkout") as checkout, \
                    patch.object(evidence, "GitHub", return_value=fixture):
                gate.main("authorize")
                checkout.assert_called_once_with(SHA)
            return output.read_text() if output.exists() else "", summary.read_text()

    def test_full_resume_requires_exact_first_attempt_main_and_human_receipt(self):
        output, summary = self.authorize(ResumeGitHub())
        self.assertEqual(output, "issuer_run_id=303\nci_run_id=808\nbaseline=99\n")
        self.assertIn("AUTHORIZED", summary)
        fixture = ResumeGitHub()
        fixture.main = "b" * 40
        self.assertEqual(self.authorize(fixture)[0], "")
        self.assertIn("STALE_EVIDENCE", self.authorize(fixture)[1])
        for intent, baseline in (("evidence-only", ""), ("draft", "99")):
            with self.subTest(intent=intent):
                fixture = ResumeGitHub()
                fixture.receipt.update(productionIntent=intent, productionBaselineVersionCode=baseline)
                self.assertIn("NO_AUTO_RESUME", self.authorize(fixture)[1])

    def test_resume_payload_and_live_github_metadata_are_independent_gates(self):
        for section, key, bad in [
            ("workflow_run", "head_sha", "b" * 40), ("workflow_run", "run_attempt", 2),
            ("workflow_run", "conclusion", "failure"), ("workflow_run", "event", "pull_request"),
            ("workflow_run", "head_branch", "topic"), ("workflow_run", "id", 999),
            ("workflow_run", "head_repository", {"id": 999}),
            ("workflow_run", "actor", {"type": "Bot", "id": 505}),
            ("workflow", "id", 999), ("workflow", "path", ".github/workflows/other.yml"),
            ("repository", "fork", True),
        ]:
            fixture = ResumeGitHub()
            fixture.event[section][key] = bad
            with self.subTest(section=section, key=key), self.assertRaises(evidence.EvidenceError):
                self.authorize(fixture)
        for key, bad in (("run_attempt", 2), ("workflow_id", 999),
                         ("triggering_actor", {"type": "User", "id": 900})):
            fixture = ResumeGitHub()
            fixture.run[key] = bad
            with self.subTest(api=key), self.assertRaises(evidence.EvidenceError):
                self.authorize(fixture)

    def test_ci_requires_exact_success_and_never_selects_an_alternate_run(self):
        for key, bad in [("run_attempt", 2), ("status", "queued"), ("conclusion", "cancelled"),
                         ("conclusion", "failure"), ("head_sha", "b" * 40), ("event", "workflow_dispatch"),
                         ("path", ".github/workflows/ci.yml"), ("workflow_id", 999),
                         ("head_repository", {"id": 999}), ("head_branch", "topic")]:
            fixture = ResumeGitHub()
            fixture.ci_run[key] = bad
            with self.subTest(key=key, bad=bad), self.assertRaisesRegex(evidence.EvidenceError, "CI"):
                self.authorize(fixture)
        fixture = ResumeGitHub()
        fixture.ci_matches["total_count"] = 2
        with self.assertRaisesRegex(evidence.EvidenceError, "one designated"):
            self.authorize(fixture)
        with self.assertRaisesRegex(evidence.EvidenceError, "run identity"):
            gate.verify_ci(CONTEXT, ResumeGitHub(), 809)

    def test_receiver_binds_human_intent_to_original_screenshot_bytes(self):
        fixture = ResumeGitHub()
        context = evidence.Context.from_environment(env(), fixture.event)
        with tempfile.TemporaryDirectory() as directory:
            _, proof = evidence.receive(context, fixture, Path(directory), event=fixture.event,
                                        production_status="completed")
            self.assertEqual(json.loads(proof.read_text())["productionBaselineVersionCode"], "99")
        fixture.receipt["manifestSha256"] = "0" * 64
        for mode in ("draft", "completed"):
            with tempfile.TemporaryDirectory() as directory, self.assertRaisesRegex(
                    evidence.EvidenceError, "matching human-approved"):
                evidence.receive(context, fixture, Path(directory), event=fixture.event, production_status=mode)

    def test_producer_requires_production_intent_in_original_dispatch(self):
        manifest, files = fixture()
        invocation, event = human_input(archive(manifest, files))
        invocation.update(PRODUCTION_INTENT="completed", PRODUCTION_BASELINE_VERSION_CODE="99")
        with self.assertRaises(issuer.evidence.EvidenceError):
            issuer.IssueContext.from_environment(invocation, event)
        event["inputs"].update(production_intent="completed", production_baseline_version_code="99")
        self.assertEqual(issuer.IssueContext.from_environment(invocation, event).production_baseline, "99")
        for bad in ("0", "00099", "2100000001", "link"):
            with self.subTest(bad=bad), self.assertRaises(issuer.evidence.EvidenceError):
                issuer.IssueContext.from_environment(dict(invocation, PRODUCTION_BASELINE_VERSION_CODE=bad), event)

    def test_prior_and_ambiguous_markers_stop_before_play(self):
        fixture = ResumeGitHub()
        gate.require_no_marker(CONTEXT, fixture, "production")
        for markers in ({"total_count": 1, "artifacts": [{"expired": True}]}, {},
                        {"total_count": 0, "artifacts": [{"expired": False}]}):
            fixture.markers = markers
            with self.subTest(markers=markers), self.assertRaisesRegex(evidence.EvidenceError, "RECONCILE_PLAY"):
                gate.require_no_marker(CONTEXT, fixture, "production")


if __name__ == "__main__":
    unittest.main()
