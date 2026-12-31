#!/usr/bin/env python3
"""Bring the stand's running realm in line with infra/keycloak/realm.template.json.

Keycloak imports the template only into an empty volume, so later realm settings reach an existing
stand through the admin API: sign-in languages, security policy, required actions, sign-in flows, realm roles
of the template's demo accounts, the polka-web client and the realm's mail server. Users, passwords,
credentials and sessions stay as they are.

    sync_realm.py <realm.template.json> <https origin of the stand> <.env with Keycloak admin login> [--sessions-only]

--sessions-only updates and verifies only online session timeouts, without rebuilding sign-in flows.

The admin API is reached at KC_URL (default http://127.0.0.1:8180, published on loopback only).
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

if len(sys.argv) not in (4, 5) or (len(sys.argv) == 5 and sys.argv[4] not in ("--sessions-only", "--server")):
    sys.exit("usage: sync_realm.py <template> <origin> <env> [--sessions-only|--server]")
server = sys.argv[-1] == "--server"
template_path, origin, env_path = sys.argv[1:4]
template = json.load(open(template_path, encoding="utf-8"))
web = next(c for c in template["clients"] if c["clientId"] == "polka-web")
if server and (template.get("users") or web.get("redirectUris") != [origin + "/*"] or
               web.get("webOrigins") != [origin] or template.get("sslRequired") != "external"):
    sys.exit("Server update requires the generated server realm")
with open(env_path, encoding="utf-8") as env_file:
    env = dict(line.rstrip("\n").split("=", 1) for line in env_file if "=" in line and not line.startswith("#"))
base = os.environ.get("KC_URL", "http://127.0.0.1:8180")
realm = template["realm"]
# Loopback only: never send the admin password through a proxy from the environment.
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
q = lambda segment: urllib.parse.quote(segment, safe="")

_token = ("", 0.0)


def token():
    global _token
    if time.monotonic() - _token[1] > 30:  # master admin tokens live 60 s
        form = urllib.parse.urlencode({
            "grant_type": "password", "client_id": "admin-cli",
            "username": env["KC_BOOTSTRAP_ADMIN_USERNAME"], "password": env["KC_BOOTSTRAP_ADMIN_PASSWORD"],
        }).encode()
        with http.open(base + "/realms/master/protocol/openid-connect/token", form) as response:
            _token = (json.load(response)["access_token"], time.monotonic())
    return _token[0]


def api(method, path, body=None, target=None):
    request = urllib.request.Request(
        f"{base}/admin/realms/{target or realm}{path}", method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"},
    )
    try:
        with http.open(request) as response:
            data = response.read()
            return json.loads(data) if data else None
    except urllib.error.HTTPError as error:
        if method == "GET" and error.code == 404:
            return None
        sys.exit(f"Keycloak {method} {path}: {error.code}")


# Keycloak accepts connections a little after its container starts.
for attempt in range(90):
    try:
        token()
        break
    except (urllib.error.URLError, ConnectionError):
        if attempt == 89:
            sys.exit("Keycloak is not ready")
        time.sleep(2)

# Session length is separate from access-token lifetime: short tokens continue to renew silently.
session_keys = ("ssoSessionIdleTimeout", "ssoSessionMaxLifespan",
                "clientSessionIdleTimeout", "clientSessionMaxLifespan")
sessions = {key: template[key] for key in session_keys}
api("PUT", "", sessions)
current = api("GET", "")
if any(current.get(key) != value for key, value in sessions.items()):
    sys.exit("realm session timeouts differ from the template")
if sys.argv[-1] == "--sessions-only":
    print(f"Realm {realm}: online session idle/max = {sessions['ssoSessionMaxLifespan']} seconds")
    sys.exit(0)

# Keycloak skips imports when the realm already exists. Keep upgraded installations
# in sync with fresh ones, without replacing the realm or its user profiles.
login_keys = ("loginTheme", "emailTheme", "internationalizationEnabled", "supportedLocales", "defaultLocale")
api("PUT", "", {key: template[key] for key in login_keys})
login = api("GET", "")
if (any(login.get(key) != template[key] for key in login_keys if key != "supportedLocales")
        or set(login.get("supportedLocales", [])) != set(template["supportedLocales"])):
    sys.exit("realm languages or sign-in and email themes differ from the template")

# Sign-in security: brute force detection, password and TOTP policy. Keycloak replaces the OTP
# policy as a whole, so all otpPolicy* keys always travel together.
security = ("bruteForce", "permanentLockout", "failureFactor", "waitIncrement", "maxFailureWait",
            "maxDeltaTime", "quickLoginCheck", "minimumQuickLoginWait", "passwordPolicy", "otpPolicy")
api("PUT", "", {key: value for key, value in template.items() if key.startswith(security)})
# The administrators' realm is reachable from the local network (infra/lan/Caddyfile), so its login
# gets the same brute force detection; its password policy is left alone.
api("PUT", "", {key: value for key, value in template.items() if key.startswith(security[:8])}, target="master")
if server:
    settings = {"sslRequired": template["sslRequired"]}
    if env.get("SMTP_HOST"):
        secure = env.get("SMTP_SECURE") == "1"
        smtp = {"host": env["SMTP_HOST"], "port": env.get("SMTP_PORT", "587"), "from": env["SMTP_FROM"],
                "fromDisplayName": "Polka", "ssl": str(secure).lower(), "starttls": str(not secure).lower(),
                "auth": str(bool(env.get("SMTP_USER"))).lower()}
        if env.get("SMTP_USER"):
            smtp.update(user=env["SMTP_USER"], password=env["SMTP_PASSWORD"])
        settings["smtpServer"] = smtp
    elif (current.get("smtpServer") or {}).get("host") == "mail" and current["smtpServer"].get("port") == "1025":
        settings["smtpServer"] = {}
    api("PUT", "", settings)
else:
    api("PUT", "", {"smtpServer": {"host": "mail", "port": "1025", "from": "polka@polka.test",
                                   "fromDisplayName": "Polka", "ssl": "false", "starttls": "false", "auth": "false"}})

# Realm roles, and the template's roles for the template's own (demo) accounts. Roles of any other
# account are never touched.
for role in template.get("roles", {}).get("realm", []):
    if api("GET", "/roles/" + q(role["name"])) is None:
        api("POST", "/roles", role)
    else:
        api("PUT", "/roles/" + q(role["name"]), role)
for user in template.get("users", []):
    found = api("GET", "/users?exact=true&username=" + q(user["username"])) or []
    roles = [api("GET", "/roles/" + q(name)) for name in user.get("realmRoles", [])]
    if found and roles:
        api("POST", f"/users/{found[0]['id']}/role-mappings/realm", roles)

# Temporary passwords trigger UPDATE_PASSWORD. Permanent credentials do not.
# New users enroll TOTP and recovery codes. Passkey registration stays off.
for action in template.get("requiredActions", []):
    if api("GET", "/authentication/required-actions/" + q(action["alias"])) is None:
        api("POST", "/authentication/register-required-action",
            {"providerId": action["providerId"], "name": action["name"]})
    api("PUT", "/authentication/required-actions/" + q(action["alias"]), action)
    if server:
        saved = api("GET", "/authentication/required-actions/" + q(action["alias"]))
        if not saved or any(saved.get(key) != action[key] for key in ("providerId", "enabled", "defaultAction")):
            sys.exit("Keycloak required action differs from server profile: " + action["alias"])

# polka-web: the template's settings plus this stand's HTTPS origin; protocol mappers stay.
client = api("GET", "/clients?clientId=polka-web")[0]
attributes = client.get("attributes", {})
client.update({key: value for key, value in web.items() if key != "protocolMappers"})
client["redirectUris"] = list(dict.fromkeys([*web["redirectUris"], origin + "/*"]))
client["webOrigins"] = list(dict.fromkeys([*web["webOrigins"], origin]))
client["attributes"] = {**attributes, **web.get("attributes", {}), "post.logout.redirect.uris": "+"}
api("PUT", "/clients/" + client["id"], client)
if server:
    saved = api("GET", "/clients/" + client["id"])
    if any(saved.get(key) != web[key] for key in ("redirectUris", "webOrigins", "directAccessGrantsEnabled")):
        sys.exit("Keycloak client differs from server profile")

# Sign-in flows. The API cannot reorder or reconfigure an existing flow reliably, so every sync builds
# the template's flows anew under a versioned alias and checks them step by step; only then one realm
# update switches the bindings to them, and the previous versions are deleted after the switch. If
# anything fails before the switch, the realm keeps signing in through its current flows with their
# second factor; a half-built version stays unbound and the next sync deletes it.
flows = {flow["alias"]: flow for flow in template.get("authenticationFlows", [])}
configs = {config["alias"]: config for config in template.get("authenticatorConfig", [])}
bindings = ("browserFlow", "directGrantFlow", "resetCredentialsFlow", "clientAuthenticationFlow",
            "dockerAuthenticationFlow", "registrationFlow", "firstBrokerLoginFlow")
suffix = time.strftime(" v%Y%m%d%H%M%S", time.gmtime())
versioned = lambda alias: alias + suffix
# A config may name a flow (conditional "flow executed"): it must name the flow of the same version.
config_of = lambda alias: {**configs[alias], "alias": versioned(alias), "config": {
    key: versioned(value) if value in flows else value for key, value in configs[alias]["config"].items()}}


def ours(alias):
    """The template's flows, unversioned (before this scheme) or of any version."""
    return any(alias == name or re.fullmatch(re.escape(name) + r" v\d{14}", alias) for name in flows)


def build(alias):
    target = q(versioned(alias))
    for execution in sorted(flows[alias]["authenticationExecutions"], key=lambda e: e["priority"]):
        if execution["authenticatorFlow"]:
            sub = flows[execution["flowAlias"]]
            api("POST", f"/authentication/flows/{target}/executions/flow",
                {"alias": versioned(sub["alias"]), "type": sub["providerId"], "description": sub.get("description", "")})
        else:
            api("POST", f"/authentication/flows/{target}/executions/execution",
                {"provider": execution["authenticator"]})
        # A new step is appended with the highest priority, i.e. it is the last one of this level.
        added = [step for step in api("GET", f"/authentication/flows/{target}/executions") if step["level"] == 0][-1]
        added["requirement"] = execution["requirement"]
        api("PUT", f"/authentication/flows/{target}/executions", added)
        if "authenticatorConfig" in execution:
            api("POST", f"/authentication/executions/{added['id']}/config", config_of(execution["authenticatorConfig"]))
        if execution["authenticatorFlow"]:
            build(execution["flowAlias"])


# The new version must match the template step for step before anything signs in through it.
def expected(alias, level=0):
    for execution in sorted(flows[alias]["authenticationExecutions"], key=lambda e: e["priority"]):
        name = versioned(execution["flowAlias"]) if execution["authenticatorFlow"] else execution["authenticator"]
        yield level, name, execution["requirement"]
        if execution["authenticatorFlow"]:
            yield from expected(execution["flowAlias"], level + 1)


top = [flow for flow in flows.values() if flow["topLevel"]]
for flow in top:
    api("POST", "/authentication/flows", {**{key: flow[key] for key in
                                              ("description", "providerId", "topLevel", "builtIn")},
                                           "alias": versioned(flow["alias"])})
    build(flow["alias"])
for flow in top:
    steps = api("GET", f"/authentication/flows/{q(versioned(flow['alias']))}/executions")
    actual = [(s["level"], s["displayName"] if s.get("authenticationFlow") else s["providerId"], s["requirement"])
              for s in steps]
    if actual != list(expected(flow["alias"])):
        sys.exit(f"flow {versioned(flow['alias'])} differs from the template, bindings unchanged: {actual}")
wanted = {key: versioned(template[key]) for key in bindings if template.get(key) in flows}
api("PUT", "", wanted)
current = api("GET", "")
if any(current.get(key) != alias for key, alias in wanted.items()):
    sys.exit("realm bindings did not switch to the new flows")
bound = {current.get(key) for key in bindings}
for existing in api("GET", "/authentication/flows"):
    if ours(existing["alias"]) and existing["alias"] not in bound and not existing["alias"].endswith(suffix):
        api("DELETE", "/authentication/flows/" + existing["id"])
print(f"Realm {realm} synced with {os.path.relpath(template_path)}, sign-in flows{suffix}")
