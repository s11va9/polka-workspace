import json
import unittest
from unittest.mock import patch

from scripts.ops import health


class HealthTests(unittest.TestCase):
    def probe(self, *, scanner="healthy", sample=True, **counters):
        names = {name: "healthy" for name in health.SERVICES}
        names.update(web="none", proxy="none", clamav=scanner)
        docker_rows = "\n".join(f"polka-{s}-1 running {v}" for s, v in names.items())
        metrics = dict(ageSeconds=1, pending=0, oldestSeconds=0, quarantined=0, jobFailures=0)
        metrics.update(counters)
        with patch.object(health, "docker", side_effect=[docker_rows, json.dumps(metrics) if sample else ""]):
            return health.inspect("polka")

    def test_running_proxy_and_web_can_have_no_healthcheck(self):
        self.assertTrue(self.probe()["ok"])

    def test_missing_heartbeat_and_unknown_counters_fail_closed(self):
        self.assertFalse(self.probe(scanner="none")["ok"])
        self.assertFalse(self.probe(sample=False)["ok"])
        self.assertFalse(self.probe(quarantined=None)["ok"])

    def test_independent_alarms(self):
        result = self.probe(scanner="unhealthy", ageSeconds=61, oldestSeconds=301,
                            quarantined=2, jobFailures=1)
        self.assertEqual(result["faults"], ["clamav", "outbox_stale", "outbox_backlog",
                                             "outbox_quarantine", "scheduled_job_failed"])
        self.assertFalse(result["ok"])
