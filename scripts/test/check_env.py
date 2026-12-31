#!/usr/bin/env python3
"""Create throwaway secrets and an OIDC realm for one isolated check run.

Values are random per run and never printed. POLKA_CHECK_TOKEN_LIFESPAN (seconds)
shortens access tokens for session-renewal scenarios; the development realm is unaffected.
"""
from pathlib import Path
import json, os, re, shutil, sys

state = Path(sys.argv[1])
root = Path(__file__).resolve().parents[2]
# This directory is deleted and recreated: accept only <repo>/.local/check/polka-check[-name].
if not re.fullmatch(r"polka-check(-[a-z0-9-]+)?", state.name) or state.resolve() != (
    root / ".local/check" / state.name
):
    sys.exit(f"refusing to manage unexpected state directory {state}")
shutil.rmtree(state, ignore_errors=True)
(state / "keycloak").mkdir(parents=True)
os.chmod(state / "keycloak", 0o755)

values = {
    "POSTGRES_PASSWORD": os.urandom(24).hex(),
    "MINIO_ROOT_USER": "polka-check-admin",
    "MINIO_ROOT_PASSWORD": os.urandom(24).hex(),
    "POLKA_DEMO_PASSWORD": os.urandom(24).hex(),
    "KC_BOOTSTRAP_ADMIN_USERNAME": "polka-check-admin",
    "KC_BOOTSTRAP_ADMIN_PASSWORD": os.urandom(24).hex(),
    "POLKA_CHECK_REALM_DIR": str((state / "keycloak").resolve()),
    # TOTP secret of the fixture users in this run's realm; tests compute codes from it.
    "POLKA_TOTP_SECRET": os.urandom(20).hex()[:20].upper(),
}
env = state / ".env"
env.write_text("".join(f"{k}={v}\n" for k, v in values.items()))
os.chmod(env, 0o600)

template = (root / "infra/keycloak/realm.template.json").read_text()
realm = json.loads(template.replace("${POLKA_DEMO_PASSWORD}", values["POLKA_DEMO_PASSWORD"]))
lifespan = os.environ.get("POLKA_CHECK_TOKEN_LIFESPAN")
if lifespan:
    realm["accessTokenLifespan"] = int(lifespan)
# Fixture users already have TOTP, so tests sign in with password + code like everyone else.
# One code may be reused within its 30 s window here only, because many tests sign in the same
# user back to back; tests/integration/identity/mfa.spec.ts checks reuse with the realm setting off.
otp_data = json.dumps({"subType": "totp", "digits": 6, "counter": 0, "period": 30, "algorithm": "HmacSHA1"})
for user in realm.get("users", []):
    user["credentials"] = [c for c in user.get("credentials", []) if c.get("type") != "otp"] + [
        {"type": "otp", "userLabel": "check", "secretData": json.dumps({"value": values["POLKA_TOTP_SECRET"]}),
         "credentialData": otp_data}
    ]
    # Here they are ordinary accounts: the dev stand's demo exemption from the second factor would
    # hide the sign-in path every real user goes through. Exemption tests grant the role themselves.
    user["realmRoles"] = [r for r in user.get("realmRoles", []) if r != "polka-demo"]
realm["otpPolicyCodeReusable"] = True
# Tests get tokens by password grant (with the TOTP code) through their own client, polka-check, which
# exists only in this throwaway realm. polka-web stays exactly as the stands import it, without the
# password grant (F-005); tests/integration/identity/realm-security.spec.ts checks that.
web = next(c for c in realm["clients"] if c["clientId"] == "polka-web")
realm["clients"].append({**web, "clientId": "polka-check", "standardFlowEnabled": False,
                         "directAccessGrantsEnabled": True, "redirectUris": [], "webOrigins": []})
# Keycloak mail goes to the run's local mail trap (service "mail" in compose.check.yml).
realm["smtpServer"] = {"host": "mail", "port": "1025", "from": "polka@polka.test",
                       "fromDisplayName": "ПОЛКА", "ssl": "false", "starttls": "false", "auth": "false"}
target = state / "keycloak/realm.json"
target.write_text(json.dumps(realm, ensure_ascii=False))
os.chmod(target, 0o644)
print("Isolated check secrets and realm created; values are not printed")
