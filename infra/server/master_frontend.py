#!/usr/bin/env python3
"""Keep Keycloak administration on the server's loopback address.

    master_frontend.py <.env with Keycloak admin login> <loopback base, e.g. http://127.0.0.1:8180>

The master realm (administrators' sign-in) gets the loopback base as its frontend URL, so the
administration console signs in through the SSH tunnel; the proxy refuses /realms/master publicly.
"""
import json, sys, urllib.parse, urllib.request

env_path, base = sys.argv[1:3]
with open(env_path, encoding="utf-8") as env_file:
    env = dict(line.rstrip("\n").split("=", 1) for line in env_file if "=" in line and not line.startswith("#"))
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # loopback only, never via a proxy
form = urllib.parse.urlencode({
    "grant_type": "password", "client_id": "admin-cli",
    "username": env["KC_BOOTSTRAP_ADMIN_USERNAME"], "password": env["KC_BOOTSTRAP_ADMIN_PASSWORD"],
}).encode()
with http.open(base + "/realms/master/protocol/openid-connect/token", form) as response:
    token = json.load(response)["access_token"]
headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
with http.open(urllib.request.Request(base + "/admin/realms/master", headers=headers)) as response:
    realm = json.load(response)
attributes = {**realm.get("attributes", {}), "frontendUrl": base}
request = urllib.request.Request(base + "/admin/realms/master", method="PUT", headers=headers,
                                 data=json.dumps({"attributes": attributes}).encode())
http.open(request).close()
print("Keycloak administration bound to " + base)
