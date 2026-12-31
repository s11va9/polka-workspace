#!/usr/bin/env python3
"""Write the Keycloak import realm for a server installation: the template without demo accounts.

    realm.py <realm.template.json> <https origin> <output realm.json>

Accounts are created later by an administrator in Keycloak. Sign-in policy, second factor flows and
the polka-web client come from the template; the client accepts only this installation's origin.
"""
import json, os, sys

template_path, origin, output = sys.argv[1:4]
realm = json.load(open(template_path, encoding="utf-8"))
realm.pop("users", None)
realm["sslRequired"] = "external"
web = next(c for c in realm["clients"] if c["clientId"] == "polka-web")
web["redirectUris"] = [origin + "/*"]
web["webOrigins"] = [origin]
web.setdefault("attributes", {})["post.logout.redirect.uris"] = "+"
realm.pop("smtpServer", None)
text = json.dumps(realm, ensure_ascii=False, indent=2)
if "${" in text:
    sys.exit("Template still contains a placeholder; refusing to write the realm")
os.makedirs(os.path.dirname(output), exist_ok=True)
with open(output, "w", encoding="utf-8") as file:
    file.write(text + "\n")
os.chmod(output, 0o644)  # read by the Keycloak container user; contains no secrets
