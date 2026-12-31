import os
from pathlib import Path
import re
import secrets
import sys

path = Path(sys.argv[1])
if not path.is_file() or path.is_symlink() or path.stat().st_mode & 0o077:
    sys.exit("Server .env must be a private regular file (chmod 600)")
data = path.read_text(encoding="utf-8")
env = dict(line.split("=", 1) for line in data.splitlines() if "=" in line and not line.startswith("#"))
generated = {}
for service in ("API", "WORKER", "COLLAB", "IDENTITY"):
    generated[f"{service}_DB_PASSWORD"] = secrets.token_hex(24)
for service in ("API", "WORKER"):
    generated[f"{service}_S3_USER"] = "polka-" + secrets.token_hex(6)
    generated[f"{service}_S3_PASSWORD"] = secrets.token_hex(24)
for key in generated:
    if key in env and not re.fullmatch(r"[a-zA-Z0-9_-]{12,128}" if key.endswith("_USER") else
                                      r"[a-zA-Z0-9_-]{32,128}", env[key]):
        sys.exit(f"Invalid server credential format for {key}")
if env.get("SMTP_HOST"):
    if not re.fullmatch(r"[\w.\-]+", env["SMTP_HOST"]) or "@" not in env.get("SMTP_FROM", ""):
        sys.exit("Configure SMTP_HOST and SMTP_FROM (plain address)")
    port = env.get("SMTP_PORT", "587")
    if not port.isdecimal() or not 1 <= int(port) <= 65535 or env.get("SMTP_SECURE", "0") not in ("0", "1"):
        sys.exit("Invalid SMTP port or TLS mode")
    if bool(env.get("SMTP_USER")) != bool(env.get("SMTP_PASSWORD")):
        sys.exit("SMTP credentials are incomplete")
    if any(re.search(r"""[\s$'"#\\]""", value) for key, value in env.items() if key.startswith("SMTP_")):
        sys.exit("Use literal SMTP values without shell or .env substitutions")
missing = [f"{key}={value}\n" for key, value in generated.items() if key not in env]
if missing:
    with path.open("a", encoding="utf-8") as output:
        if not data.endswith("\n"):
            output.write("\n")
        output.writelines(missing)
        output.flush()
        os.fsync(output.fileno())
