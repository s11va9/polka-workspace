#!/usr/bin/env python3
"""Read Compose health and optionally deliver changes to the on-call mailbox."""
import argparse
from datetime import datetime, timezone
from email.errors import MessageError
import json
from pathlib import Path
import re
import subprocess
import sys

if __package__:
    from . import alerts
else:
    import alerts


SERVICES = ("api", "web", "worker", "collab", "postgres", "minio", "keycloak", "clamav")
SQL = """
SELECT json_build_object(
    'ageSeconds', floor(extract(epoch FROM now() - last_success_at)),
    'pending', (last_result->>'pending')::bigint,
    'oldestSeconds', floor((last_result->>'oldestSeconds')::numeric),
    'quarantined', (last_result->>'quarantined')::bigint,
    'jobFailures', (SELECT count(*) FROM job_runs
      WHERE job IN ('document_compaction','audit_log_retention') AND consecutive_failures>0)
) FROM job_runs WHERE job='outbox'
"""


def docker(*args):
    return subprocess.run(["docker", *args], check=True, text=True, timeout=15,
                          capture_output=True).stdout.strip()


def inspect(project):
    services = SERVICES + (("proxy",) if project == "polka" else ())
    # Docker templates restrict output at the source. Never collect full inspect data or logs.
    prefix = f"{project}-"
    rows = docker("ps", "--all", "--filter", f"label=com.docker.compose.project={project}",
                  "--format", "{{.Names}} {{.State}} {{.HealthStatus}}").splitlines()
    containers = {}
    for row in rows:
        name, state, *health = row.split()
        containers[name] = health[0] if health and health[0] != "none" and state == "running" else state
    status = {name: containers.get(f"{prefix}{name}-1", "missing") for name in services}
    process_only = {"web", "proxy"}
    if project == "polka-dev":
        process_only.add("keycloak")
    faults = [name for name, state in status.items()
              if state != "healthy" and not (state == "running" and name in process_only)]
    metrics = {}
    if "postgres" not in faults:
        value = docker("exec", "-e", "PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=5000",
                       f"{prefix}postgres-1", "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
                       "-U", "polka", "-d", "polka", "-c", SQL)
        if value:
            metrics = json.loads(value)
    counters = {"ageSeconds", "pending", "oldestSeconds", "quarantined", "jobFailures"}
    if not isinstance(metrics, dict) or set(metrics) != counters or any(
        type(value) is not int or value < 0 for value in metrics.values()
    ):
        metrics = {}
        faults.append("outbox_metrics_missing")
    else:
        if metrics["ageSeconds"] > 60:
            faults.append("outbox_stale")
        if metrics["oldestSeconds"] > 300:
            faults.append("outbox_backlog")
        if metrics["quarantined"]:
            faults.append("outbox_quarantine")
        if metrics["jobFailures"]:
            faults.append("scheduled_job_failed")
    return {"ok": not faults, "faults": faults, "services": status, "queue": metrics}


def probe(project, config=None):
    try:
        result = inspect(project)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        result = {"ok": False, "faults": ["probe_unavailable"]}
    if config:
        fault, age = alerts.backup_status(config, project, datetime.now(timezone.utc))
        result["backupAgeSeconds"] = age
        if fault:
            result["ok"] = False
            result["faults"].append(fault)
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="polka")
    parser.add_argument("--monitor-config", type=Path, help="Private JSON file for backup checks and SMTP alerts")
    parser.add_argument("--check-only", action="store_true", help="Probe without sending mail or recording state")
    args = parser.parse_args(argv)
    if not re.fullmatch(r"polka(?:-dev|-check(?:-[a-z0-9]+)*)?", args.project):
        parser.error("Expected polka, polka-dev or a disposable polka-check project")
    config = None
    if args.monitor_config:
        try:
            config = alerts.read_config(args.monitor_config.absolute())
        except (OSError, KeyError, TypeError, ValueError, RuntimeError, MessageError):
            print('{"ok":false,"faults":["monitor_config_invalid"]}')
            return 3
    if not config or args.check_only:
        result = probe(args.project, config)
    else:
        directory = args.monitor_config.absolute().parent
        try:
            with alerts.locked(directory):
                result = probe(args.project, config)
                result["notification"] = alerts.notify(config, directory, args.project, result)
        except BlockingIOError:
            print('{"ok":false,"faults":["monitor_busy"]}')
            return 3
        except (OSError, KeyError, TypeError, ValueError, RuntimeError, MessageError):
            print('{"ok":false,"faults":["monitor_state_invalid"]}')
            return 3
    print(json.dumps(result, separators=(",", ":")))
    if result.get("notification") == "failed":
        return 3
    return 0 if result["ok"] else 2


if __name__ == "__main__":
    sys.exit(main())
