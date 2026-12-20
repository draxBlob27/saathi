"""Offline deployment checks. All AWS, curl and Docker calls pass through fakes."""

import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import textwrap
import unittest

HERE = Path(__file__).resolve().parent

FAKE = r'''#!/bin/bash
set -eu
echo "${0##*/} $*" >> "$TMPDIR/calls"
case "${0##*/} $*" in
  "aws sts "*) echo 123456789012 ;;
  "aws cloudformation describe-stacks "*Parameters*)
    if [[ -n ${PREVIOUS:-} ]]; then
      echo "HostAmi ami-abc"
      echo "SnsCareId $PREVIOUS"
    else
      echo 'Stack does not exist' >&2; exit 1
    fi ;;
  "aws ssm get-parameter "*) echo ami-123 ;;
  "docker build "*|"docker tag "*|"docker --config "*push*) ;;
  "aws cloudformation deploy "*app.yaml*) echo "$*" | sed -E 's/.*ReleaseTag=([a-f0-9]+).*/\1/' > "$TMPDIR/tag" ;;
  "aws cloudformation deploy "*registry.yaml*) ;;
  "aws cloudformation describe-stacks "*RepositoryName*) echo test ;;
  "aws cloudformation describe-stacks "*RepositoryUri*) echo 123456789012.dkr.ecr.ap-south-1.amazonaws.com/test ;;
  "aws cloudformation describe-stacks "*Url*) echo https://test.invalid ;;
  "aws cloudformation describe-stacks "*PoolId*) echo ap-south-1_test ;;
  "aws cloudformation describe-stacks "*TopicArn*) echo test-topic ;;
  "aws ecr get-login-password"*) echo dummy ;;
  "docker --config "*login*) grep -x dummy >/dev/null ;;
  "aws ecr describe-images "*) printf 'sha256:%064d\n' 1 ;;
  "curl "*/api/journey) echo "${ANON:-401}" ;;
  "curl "*)
    while [[ $1 != -D ]]; do shift; done
    if [[ ${!#} == */api/health ]]; then
      printf 'X-Saathi-Release: %s\r\n' "${STALE:-$(cat "$TMPDIR/tag")}" > "$2"; echo 200
    else
      echo 'Location: https://saathi-123456789012-test.auth.ap-south-1.amazoncognito.com/oauth2/authorize?state=hidden' > "$2"
      echo "Set-Cookie: __Host-saathi-login=hidden; ${COOKIE:-Secure}" >> "$2"; echo 303
    fi ;;
  "sleep "*) ;;
  *) echo "Unexpected fake request" >&2; exit 2 ;;
esac
'''


class DeployTests(unittest.TestCase):
    def invoke(self, flag="--apply", **env):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for program in ("aws", "docker", "curl", "sleep"):
                (root / program).write_text(FAKE)
                (root / program).chmod(0o700)
            process = subprocess.run(
                [HERE / "deploy.sh", flag], capture_output=True, text=True, timeout=10,
                env=dict(env, TMPDIR=directory, PATH=directory + ":" + os.environ["PATH"]),
            )
            self.assertNotIn("hidden", process.stdout + process.stderr)
            log = root / "calls"
            return process, log.read_text() if log.exists() else ""

    def test_dry_run_and_invalid_parameters_never_contact_aws(self):
        result, log = self.invoke("--dry-run")
        self.assertEqual((result.returncode, log), (0, ""))
        result, log = self.invoke(SAATHI_BEDROCK_MODEL_ID="*")
        self.assertEqual((result.returncode, log), (1, ""))

    def test_deploy_and_update(self):
        result, log = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("HostAmi=ami-123", log)
        self.assertIn("ImageDigest=sha256:", log)
        result, log = self.invoke(PREVIOUS="care", SAATHI_SNS_CARE_ID="care")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("HostAmi=ami-abc", log)
        self.assertNotIn("ssm get-parameter", log)
        self.assertIn("SNS topic test-topic", result.stdout)

    def test_reject_sns_reassignment_before_changes(self):
        result, log = self.invoke(PREVIOUS="care", SAATHI_SNS_CARE_ID="other")
        self.assertIn("Refusing", result.stderr)
        self.assertNotIn("deploy --", log)

    def test_failed_rollout(self):
        for settings, message in (({"STALE": "old"}, "timed out"), ({"ANON": "200"}, "401"),
                                  ({"COOKIE": "HttpOnly"}, "secure login cookie")):
            with self.subTest(settings=settings):
                result, _ = self.invoke(**settings)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)

    def test_bootstrap_syntax(self):
        template = (HERE / "app.yaml").read_text()
        script = textwrap.dedent(template.split("Fn::Base64: !Sub |\n")[1].split("\nOutputs:")[0])
        script = re.sub(r"\$\{[A-Za-z:]+\}", "example", script)
        self.assertLess(len(script.encode()), 16384)
        updater = script.split("<<'SCRIPT'\n")[1].split("\nSCRIPT\n")[0]
        for code in (script, updater):
            subprocess.run(["bash", "-n"], input=code, text=True, check=True)
            if shutil.which("shellcheck"):
                subprocess.run(["shellcheck", "-"], input=code, text=True, check=True)


if __name__ == "__main__":
    unittest.main()
