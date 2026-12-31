#!/usr/bin/env python3
"""Apply only the checked-in brand/locale settings to an existing dev realm.
Use after infra/lan/up.sh: python3 infra/keycloak/apply_theme.py .env
No credentials, users, sessions or authentication flows are changed.
"""
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parents[2]
values = dict(line.rstrip("\n").split("=", 1) for line in Path(sys.argv[1]).read_text().splitlines()
              if "=" in line and not line.startswith("#"))
template = json.loads((root / "infra/keycloak/realm.template.json").read_text())
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
base = "http://127.0.0.1:8180"
form = urllib.parse.urlencode({"grant_type": "password", "client_id": "admin-cli",
                              "username": values["KC_BOOTSTRAP_ADMIN_USERNAME"],
                              "password": values["KC_BOOTSTRAP_ADMIN_PASSWORD"]}).encode()
with http.open(base + "/realms/master/protocol/openid-connect/token", form, timeout=15) as response:
    token = json.load(response)["access_token"]
keys = ("loginTheme", "emailTheme", "displayName", "internationalizationEnabled", "supportedLocales", "defaultLocale")
body = json.dumps({key: template[key] for key in keys}).encode()
request = urllib.request.Request(base + "/admin/realms/" + urllib.parse.quote(template["realm"], safe=""),
                                 data=body, method="PUT",
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
with http.open(request, timeout=15) as response:
    assert response.status == 204
print("Applied Polka sign-in and email themes and locales to dev realm")
