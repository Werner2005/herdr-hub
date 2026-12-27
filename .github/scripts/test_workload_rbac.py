"""Render the actual chart to guard workload exec permissions and opt-in scope."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]


@unittest.skipUnless(shutil.which("helm"), "Helm required (installed by chart CI job)")
class WorkloadRBACTests(unittest.TestCase):
    def rules(self, enabled, workspace_logs=False):
        rendered = subprocess.check_output(
            [
                "helm", "template", "herdr-hub", "charts/herdr-hub", "-n", "herdr",
                "-f", "examples/values.yaml", "--set",
                "workloads.enabled=" + str(enabled).lower(),
                "--set", "workspaces.logsEnabled=" + str(workspace_logs).lower(),
                "--show-only", "templates/rbac.yaml",
            ],
            cwd=ROOT, text=True,
        )
        return [
            (json.loads(resources), json.loads(verbs))
            for resources, verbs in re.findall(
                r"resources:\s*(\[[^\n]*\])\s*\n\s*verbs:\s*(\[[^\n]*\])", rendered
            )
        ]

    def test_exec_requires_get_and_create(self):
        rules = self.rules(True)
        self.assertIn((["pods/exec"], ["get", "create"]), rules)
        self.assertIn((["pods/log"], ["get"]), rules)
        self.assertNotIn((["pods/log"], ["get", "create"]), rules)

    def test_disabled_feature_has_no_exec_or_log_grant(self):
        for resources, _ in self.rules(False):
            self.assertNotIn("pods/exec", resources)
            self.assertNotIn("pods/log", resources)

    def test_workspace_logs_grant_does_not_enable_exec(self):
        rules = self.rules(False, workspace_logs=True)
        self.assertIn((["pods/log"], ["get"]), rules)
        self.assertFalse(any("pods/exec" in resources for resources, _ in rules))

    def test_workspace_hub_url_follows_workload_setting(self):
        cases = [
            (["workloads.hubURL=https://override.example.com"], None),
            (["workloads.enabled=true"], "https://hub.apps.example.com"),
            (["workloads.enabled=true", "gateway.hostname="], "https://hub.apps.example.com"),
            (["workloads.enabled=true", "workloads.hubURL=https://override.example.com:8443"], "https://override.example.com:8443"),
        ]
        for settings, expected in cases:
            with self.subTest(settings=settings):
                rendered = subprocess.check_output(
                    [
                        "helm", "template", "herdr-hub", "charts/herdr-hub", "-n", "herdr",
                        "-f", "examples/values.yaml", "--show-only", "templates/deployment.yaml",
                        *[flag for setting in settings for flag in ("--set", setting)],
                    ],
                    cwd=ROOT, text=True,
                )
                matches = re.findall(r'- name: WORKSPACE_HUB_URL\n\s+value: "([^"]+)"', rendered)
                self.assertEqual(matches, [] if expected is None else [expected])


if __name__ == "__main__":
    unittest.main()
