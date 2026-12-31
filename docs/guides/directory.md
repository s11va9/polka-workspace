# Connect Active Directory to Polka

**English** · [Русский](directory.ru.md) · [简体中文](directory.zh-CN.md) · [Back to Polka](../../README.md)

[System guide](index.md) · [Server setup](server.md) · **Active Directory** · [Day-to-day operations](operations.md) · [Backup and recovery](recovery.md)

Polka uses OpenID Connect (OIDC). Keycloak authenticates a directory user over LDAPS and issues the identity token. The app creates a local profile on first successful sign-in. Use this guide for **Active Directory Domain Services (AD DS)** with the [server profile](server.md). It covers password sign-in with a second factor. Windows desktop single sign-on, Microsoft Entra ID and automatic mapping of AD groups to projects are separate integrations.

## 1. Limit the pilot

- Finish the server setup first. Keep a working local Keycloak administrator and a separate local Polka administrator whose usernames and emails are outside the pilot directory. Test both before changing anything.
- Take a verified [backup](recovery.md). Choose one small organizational unit (OU), two test users and a dedicated account with read access to that OU. Exclude privileged and service accounts from the imported users. Keep the bind password in the approved secret store.
- Check usernames and email addresses for duplicates across local and directory accounts. Do not link people by matching display names. Resolve conflicts before the first import.
- Arrange DNS resolution and TCP 636 from Keycloak to the domain controller. Use its fully qualified name from the certificate. Check time synchronization, certificate validity, the server authentication purpose and chain with your administrator. See [Microsoft’s LDAPS requirements](https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/configure-ldap-signing-certificates).

## 2. Establish certificate trust

From the installation directory, replace the example values with the controller name and an independently verified **public CA chain** in PEM format. Never use a private key, the controller’s PFX file or the Caddy root certificate for this step. This [OpenSSL check](https://docs.openssl.org/3.0/man1/openssl-s_client/) tests the host path. Also test from Keycloak in step 3.

```sh
DIRECTORY_HOST=dc01.example.org
DIRECTORY_CA=/secure/directory-ca.pem
openssl s_client -connect "$DIRECTORY_HOST:636" -servername "$DIRECTORY_HOST" \
  -verify_hostname "$DIRECTORY_HOST" -verify_return_error -CAfile "$DIRECTORY_CA" </dev/null
```

Proceed only if verification succeeds. If the CA is already trusted by Keycloak, skip the next command. Otherwise use the [optional Compose file](../../infra/server/compose.directory.yml) during a maintenance window. It mounts one read-only PEM in [Keycloak’s trust directory](https://www.keycloak.org/server/keycloak-truststore). This extends trust for the Keycloak process, so approve every CA in the file.

**If `POLKA_EXTRA_COMPOSE` is already set** in the environment or `.local/server/settings`, merge the `keycloak.volumes` entry into the existing override and keep its path. The installer stores one override path. For a standard installation with no other override, run in the same shell as step 2.

```sh
install -m 0644 "$DIRECTORY_CA" .local/server/directory-ca.pem &&
POLKA_EXTRA_COMPOSE="$PWD/infra/server/compose.directory.yml" sh infra/server/up.sh
```

The installer may rebuild images and stop the app briefly. It saves the absolute path for subsequent runs. Keep the PEM and override available at that path. After a CA rotation, repeat the certificate check, update the file and restart using the installer. Preserve these files separately for recovery.

## 3. Configure the provider

Use the SSH tunnel from the installer. In Keycloak select **polka-dev → User federation → Add LDAP providers** (the LDAP option). Never add this provider to `master`. Set the vendor, edit mode and import choice before saving, since they affect default mappings. The following values illustrate a single domain. Confirm the actual names with your directory administrator. See [Keycloak LDAP federation](https://www.keycloak.org/docs/latest/server_admin/index.html#_ldap).

| Setting | Pilot value |
| --- | --- |
| Vendor / Edit mode | Active Directory / `READ_ONLY` |
| Connection URL | `ldaps://dc01.example.org:636` with StartTLS off for this URL |
| Bind type / Bind DN | `simple` over LDAPS / `CN=Polka Reader,OU=Services,DC=example,DC=org` |
| Bind credential | Enter the secret directly in the administrator console. Keep it out of Git, command lines and screenshots |
| Users DN / Search scope | `OU=PolkaPilot,DC=example,DC=org` / One Level for users directly in this OU |
| Username / RDN / UUID LDAP attributes | `sAMAccountName` / `cn` / `objectGUID` |
| Import Users / Sync Registrations | **On** / **Off** |
| Periodic sync | Leave off until the pilot scope and mappings have been verified |

Use **Test connection** and **Test authentication**. Both must succeed. Save and inspect **Mappers**. Check `mail` → email, `givenName` → first name, `sn` → last name and the **MSAD User Account Mapper** for `userAccountControl` and `pwdLastSet`. Manage password changes in AD. Never grant the `polka-demo` realm role to employees. That role bypasses the demo’s second factor.

**Why Import Users matters.** Polka expects the OIDC subject (`sub`) to be a UUID. Importing creates a local Keycloak identity while AD verifies the password. Search and login can already import records. Confirm the scope before using either. Never delete and recreate imported users to fix mappings. A new subject can leave existing tasks and memberships attached to the old identity.

## 4. Prove access and revocation

1. Find one test user. Confirm the expected name, unique email and stable Keycloak user ID. Have the user log in, enroll their authenticator and save recovery codes privately. Repeat in another browser. The same profile should open.
2. Check that the user cannot open a restricted project by direct link. Invite them to a pilot project. Invitations require `email_verified=true` and an exact match to the account address. Verify ownership through your approved process. Never mark the entire directory verified by default.
3. Grant the minimum project role in Polka and confirm only intended content becomes visible. Team and project membership are managed in Polka. Importing groups in Keycloak alone does not grant these rights.
4. Test offboarding with the second account. Disable it in Polka and AD, end its Keycloak sessions, review active access, invitations and assigned work. Check an existing tab, a fresh login and a private file. AD changes can be delayed by caches and active sessions. Record the observed delay.
5. Only then enable a scoped sync schedule if needed. Monitor failed logins, expiring certificates and changes of email or username. Retest after each Keycloak upgrade.

## If a check fails

| Symptom | First action |
| --- | --- |
| Certificate or hostname error | Check DNS from Keycloak, the SAN, CA chain and PEM mount. Keep certificate validation enabled |
| Connection works but bind fails | Confirm the service account DN, read permissions, password rotation and directory security policy |
| Sign-in succeeds but the workspace fails | Check the selected realm, UUID subject, single organization and duplicate addresses. Keep tokens out of logs |
| An invitation is missing | Check the verified address and a fresh sign-in, then the invitation state and mail queue |

For rollback, sign in with the local administrator, disable the provider and its scheduled sync, end affected sessions and test local access. Keep the identities and their IDs. If removing the optional mount, restore the previous override and saved `POLKA_EXTRA_COMPOSE` value, then run `sh infra/server/up.sh`. Never remove the PEM while the mount is configured.

---

Next → [Day-to-day operations](operations.md)
