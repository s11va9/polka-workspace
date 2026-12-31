#!/usr/bin/env python3
"""Failure drill for sync_realm.py on a throwaway Keycloak (loopback only, deleted afterwards).

A proxy in front of Keycloak fails one chosen admin API request; after every failed sync the realm must
still sign in through the flow it had, with its second factor, and the next sync must finish the job.

    python3 infra/lan/sync_realm_check.py

Needs Docker and the upstream Keycloak image used by infra/docker/app.Dockerfile.
Passwords are random and never printed.
"""
import http.server, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time
import urllib.error, urllib.parse, urllib.request

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
image = re.search(r"^FROM (quay.io/keycloak/keycloak:\S+) AS keycloak$", open(f"{root}/infra/docker/app.Dockerfile").read(), re.M)[1]
template_path = f"{root}/infra/keycloak/realm.template.json"
template = json.load(open(template_path, encoding="utf-8"))
realm = template["realm"]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


work = tempfile.mkdtemp(prefix="polka-sync-check-")
os.chmod(work, 0o755)
admin = {"KC_BOOTSTRAP_ADMIN_USERNAME": "polka-sync-check", "KC_BOOTSTRAP_ADMIN_PASSWORD": os.urandom(24).hex()}
env_path = f"{work}/.env"
with open(env_path, "w") as env_file:
    env_file.write("".join(f"{k}={v}\n" for k, v in admin.items()))
os.chmod(env_path, 0o600)
os.mkdir(f"{work}/import")
os.chmod(f"{work}/import", 0o755)
with open(f"{work}/import/realm.json", "w", encoding="utf-8") as realm_file:
    realm_file.write(open(template_path, encoding="utf-8").read().replace("${POLKA_DEMO_PASSWORD}", os.urandom(24).hex()))
os.chmod(f"{work}/import/realm.json", 0o644)
kc_port, proxy_port = free_port(), free_port()
name = "polka-sync-check-" + os.urandom(4).hex()
subprocess.run(["docker", "run", "-d", "--rm", "--name", name, "-p", f"127.0.0.1:{kc_port}:8080",
                "-e", "KC_BOOTSTRAP_ADMIN_USERNAME", "-e", "KC_BOOTSTRAP_ADMIN_PASSWORD",
                "-v", f"{work}/import:/opt/keycloak/data/import:ro", image, "start-dev", "--import-realm"],
               check=True, stdout=subprocess.DEVNULL, env={**os.environ, **admin})
kc = f"http://127.0.0.1:{kc_port}"

# Fails the n-th request whose "METHOD path" matches the pattern; everything else goes to Keycloak.
fault = {"pattern": None, "left": 0}


class Proxy(http.server.BaseHTTPRequestHandler):
    def forward(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)) or None
        if fault["pattern"] and re.search(fault["pattern"], f"{self.command} {urllib.parse.unquote(self.path)}"):
            if fault["left"] == "browserFlow":
                if "browserFlow" in json.loads(body):
                    fault["left"] = 0
            else:
                fault["left"] -= 1
            if fault["left"] == 0:
                fault["pattern"] = None
                self.send_response(500)
                self.end_headers()
                return
        headers = {k: v for k, v in self.headers.items() if k.lower() in ("authorization", "content-type")}
        request = urllib.request.Request(kc + self.path, data=body, method=self.command, headers=headers)
        try:
            with opener.open(request) as response:
                status, data = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, data = error.code, error.read()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_DELETE = forward

    def log_message(self, *args):
        pass


threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", proxy_port), Proxy).serve_forever,
                 daemon=True).start()


def sync(via_proxy):
    return subprocess.run([sys.executable, f"{root}/infra/lan/sync_realm.py", template_path, "https://polka.test",
                           env_path], env={**os.environ, "KC_URL": f"http://127.0.0.1:{proxy_port}" if via_proxy else kc},
                          capture_output=True, text=True)


def get(path):
    form = urllib.parse.urlencode({"grant_type": "password", "client_id": "admin-cli",
                                   "username": admin["KC_BOOTSTRAP_ADMIN_USERNAME"],
                                   "password": admin["KC_BOOTSTRAP_ADMIN_PASSWORD"]}).encode()
    with opener.open(kc + "/realms/master/protocol/openid-connect/token", form) as response:
        token = json.load(response)["access_token"]
    request = urllib.request.Request(f"{kc}/admin/realms/{realm}{path}", headers={"Authorization": "Bearer " + token})
    with opener.open(request) as response:
        return json.load(response)


def browser():
    """The bound browser flow, its steps, and the top-level flows that belong to the template."""
    bound = get("")["browserFlow"]
    steps = [(s["level"], s.get("displayName"), s["requirement"])
             for s in get(f"/authentication/flows/{urllib.parse.quote(bound, safe='')}/executions")]
    ours = sorted(f["alias"] for f in get("/authentication/flows") if f["alias"].startswith("polka "))
    return bound, steps, ours


def second_factor(steps):
    """The OTP form sits in a conditional second factor sub-flow of the bound flow."""
    return any(name and name.startswith("polka second factor") and requirement == "CONDITIONAL"
               for _, name, requirement in steps) and any(name == "OTP Form" for _, name, _ in steps)


def setup_condition(bound):
    """The setup sub-flow runs only when the bound version's own second factor flow did not."""
    steps = get(f"/authentication/flows/{urllib.parse.quote(bound, safe='')}/executions")
    step = next(s for s in steps if s.get("providerId") == "conditional-sub-flow-executed")
    return get("/authentication/config/" + step["authenticationConfig"])["config"]["flow_to_check"]


failures = []


def check(label, condition):
    print(("ok   " if condition else "FAIL ") + label)
    if not condition:
        failures.append(label)


try:
    for _ in range(90):
        try:
            get("")
            break
        except (urllib.error.URLError, ConnectionError, urllib.error.HTTPError):
            time.sleep(2)
    imported = browser()
    check("imported realm signs in through 'polka browser' with a second factor",
          imported[0] == "polka browser" and second_factor(imported[1]))
    drills = [
        ("creating the new top-level flow", r"^POST /admin/realms/[^/]+/authentication/flows$", 1),
        ("adding the third step of the new flow", r"^POST .*/executions/(execution|flow)$", 3),
        ("configuring a condition of the new flow", r"^POST /admin/realms/[^/]+/authentication/executions/.+/config$", 1),
        ("switching the realm bindings", r"^PUT /admin/realms/" + realm + "$", "browserFlow"),
    ]
    before = imported
    for label, pattern, nth in drills:
        fault.update(pattern=pattern, left=nth)
        result = sync(True)
        after = browser()
        check(f"failure while {label}: sync fails", result.returncode != 0 and fault["pattern"] is None)
        check(f"failure while {label}: the realm keeps its flow and second factor",
              after[0] == before[0] and after[1] == before[1] and second_factor(after[1]))
        time.sleep(1)  # versions are named by the second
    result = sync(False)
    after = browser()
    check("a clean sync finishes", result.returncode == 0)
    check("the new version is bound and keeps the second factor",
          re.fullmatch(r"polka browser v\d{14}", after[0]) is not None and second_factor(after[1]))
    check("only the bound version is left", after[2] == [after[0]])
    check("its setup condition names its own second factor flow",
          setup_condition(after[0]) == "polka second factor" + after[0].removeprefix("polka browser"))
    time.sleep(1)
    again = sync(False)
    latest = browser()
    check("a repeated sync replaces the version and deletes the previous one",
          again.returncode == 0 and latest[0] != after[0] and latest[2] == [latest[0]] and second_factor(latest[1]))
finally:
    subprocess.run(["docker", "rm", "-f", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.rmtree(work, ignore_errors=True)
sys.exit(f"{len(failures)} check(s) failed" if failures else 0)
