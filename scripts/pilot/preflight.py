#!/usr/bin/env python3
"""Read-only MVP pilot readiness. Whitelisted facts only; never log runtime secrets."""
from pathlib import Path
import datetime
import json
import subprocess
import sys
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[2]

def command(args, timeout=20):
    return subprocess.run(args, cwd=root, capture_output=True, text=True, timeout=timeout)

def collect():
    checks = []
    def check(name, passed, detail):
        checks.append({"name": name, "passed": passed, "detail": detail})
    branch = command(["git", "branch", "--show-current"]).stdout.strip()
    check("main_checkout", branch == "main", branch)
    status = command(["git", "status", "--porcelain"]).stdout.splitlines()
    changed = [line[3:] for line in status]
    check("no_app_source_diff", not any(p.startswith(("apps/", "packages/", "infra/docker/")) for p in changed), "Source changes require new build; foreign Compose binding is preserved")
    docker = ["sh", "scripts/docker.sh"]
    app = ["api", "worker", "collab", "web"]
    services = app + ["postgres", "minio", "keycloak", "mail", "proxy", "clamav"]
    result = command(docker + ["inspect", *[f"polka-dev-{s}-1" for s in services]])
    if result.returncode:
        check("system_docker_services", False, "Inspect unavailable; no daemon startup attempted")
        return checks, []
    containers = json.loads(result.stdout)
    facts = []
    envs = {}
    for service, data in zip(services, containers, strict=True):
        envs[service] = dict(item.split("=", 1) for item in data["Config"].get("Env", []) if "=" in item)
        state = data["State"]
        healthy = state.get("Health", {}).get("Status")
        check(service + "_running", bool(state.get("Running")) and healthy in (None, "healthy"), healthy or state.get("Status"))
        facts.append({"service": service, "image": data["Image"], "user": data["Config"].get("User"), "health": healthy})
    images = {f["image"] for f in facts if f["service"] in app}
    check("same_app_images", len(images) == 1, "API/worker/collab/web image IDs compared")
    check("unprivileged_app", all(f["user"] not in ("", "0", "root", "0:0") for f in facts if f["service"] in app), "Configured app users compared; no host identity changes")
    worker = envs["worker"]
    check("scanner_configured", bool(worker.get("CLAMAV_HOST")), "Missing scanner prevents clean attachments; configured does not prove EICAR/fail-closed gate")
    check("compaction_enabled", worker.get("DOCUMENT_COMPACTION_ENABLED") == "1", "Checkpoints tested in isolated contour; main flag must be explicit")
    endpoint = urlsplit(envs["api"].get("S3_PUBLIC_ENDPOINT", ""))
    check("public_files_https", endpoint.scheme == "https" and endpoint.hostname not in (None, "localhost", "127.0.0.1"), "Only endpoint scheme/loopback class checked; signed upload and ACL proof still required")
    origin = urlsplit(envs["web"].get("POLKA_PUBLIC_API_URL", ""))
    valid_origin = (origin.scheme == "https" and bool(origin.hostname)
                    and not origin.username and not origin.password
                    and origin.path in ("", "/") and not origin.query and not origin.fragment)
    check("matching_public_origins", valid_origin and origin.netloc == endpoint.netloc,
          "Browser/API upload origins must agree; credentials and signed URLs are never reported")
    cert = root / ".local/lan/polka-lan-root.crt"
    if cert.exists() and valid_origin:
        tls = command(["curl", "--noproxy", "*", "--cacert", str(cert), "--silent", "--show-error", "--output", "/dev/null", "--write-out", "%{http_code}", origin.geturl()], 15)
        check("own_ca_https", tls.returncode == 0 and tls.stdout == "200", "Own CA + HTTP status")
    else:
        check("own_ca_https", False, "Public local CA or valid HTTPS origin missing")
    ready = command(docker + ["exec", "polka-dev-api-1", "node", "-e", 'fetch("http://127.0.0.1:3000/health/ready").then(r=>{console.log(r.status);process.exitCode=r.status===200?0:1}).catch(()=>process.exitCode=1)'], 15)
    check("api_readiness", ready.returncode == 0 and ready.stdout.strip() == "200", "Internal actual readiness route")
    return checks, facts

try:
    checks, services = collect()
    report = {
        "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "sourceCommit": command(["git", "rev-parse", "HEAD"]).stdout.strip(),
        "checks": checks,
        "services": services,
        "technicalPreflightPassed": all(c["passed"] for c in checks),
        "ownerApproved": None,
        "pilotStarted": None,
        "participantCount": None,
        "pilotDaysObserved": None,
        "limits": "Read-only topology/config probe; not security/fullrunner/load/restore or staff pilot proof",
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(0 if report["technicalPreflightPassed"] else 2)
except (OSError, ValueError, subprocess.SubprocessError) as error:
    print(json.dumps({"technicalPreflightPassed": False, "errorType": type(error).__name__, "limits": "Operational probe failed; raw output/environment withheld"}))
    sys.exit(2)
