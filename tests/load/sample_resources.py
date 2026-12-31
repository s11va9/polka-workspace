#!/usr/bin/env python3
"""Read-only resource sampling restricted to one disposable Compose project."""
import datetime
import json
from pathlib import Path
import re
import subprocess
import sys
import time

project, output, duration = sys.argv[1:]
if not re.fullmatch(r"polka-check(?:-[a-z0-9]+(?:-[a-z0-9]+)*)?", project):
    raise SystemExit("Disposable project required")
seconds = int(duration)
if not 1 <= seconds <= 3600:
    raise SystemExit("Duration must be 1..3600 seconds")
root = Path(__file__).resolve().parents[2]
docker = ["sh", str(root / "scripts/docker.sh")]
end = time.monotonic() + seconds
with Path(output).open("w") as log:
    while time.monotonic() < end:
        ids = subprocess.check_output(
            docker + ["ps", "-q", "--filter", f"label=com.docker.compose.project={project}"],
            text=True, timeout=15,
        ).split()
        # An ephemeral load generator can disappear between ps and stats. Preserve
        # valid service samples and record a gap instead of discarding prior evidence.
        result = subprocess.run(
            docker + ["stats", "--no-stream", "--format", "{{json .}}", *ids],
            text=True, capture_output=True, timeout=15,
        ) if ids else None
        log.write(json.dumps({
            "at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "services": [json.loads(line) for line in result.stdout.splitlines()] if result else [],
            "complete": result.returncode == 0 if result else True,
        }) + "\n")
        log.flush()
        time.sleep(min(5, max(0, end - time.monotonic())))
