# Install Polka on a private server

**English** · [Русский](server.ru.md) · [简体中文](server.zh-CN.md) · [Back to Polka](../../README.md)

[System guide](index.md) · **Server setup** · [Active Directory](directory.md) · [Day-to-day operations](operations.md) · [Backup and recovery](recovery.md)

Use this path for a new single-server installation with HTTPS, a separate Keycloak database and no demo accounts. For a personal trial use the [local demo](../../README.md#demo). For an existing installation, use the [upgrade procedure](operations.md) and retain its original settings, volumes and secrets.

## 1. Prepare a dedicated machine

| Requirement | Pilot baseline |
| --- | --- |
| Host | Linux with a static IPv4 address, for example Debian 12 or Ubuntu 24.04. Start with 4 CPU cores, 8 GB RAM and 60 GB SSD. Allow additional space for images, attachments and backups. Measure your own workload |
| Tools | Docker Engine, a [Compose plugin](https://docs.docker.com/compose/install/linux/) with [`!override` support](https://docs.docker.com/reference/compose-file/merge/), Python 3, `iproute2`, OpenSSL, SSH client and a user authorized to run Docker |
| Network | Outbound access for builds and antivirus updates. Restrict HTTPS to intended users and SSH to administrators. Keep databases, storage and the Keycloak admin endpoint off the public network |
| Source | A clean release directory. Keep demo `.env`, `.local` and Docker volumes separate. The installer reserves the Compose project `polka` |

Use a trusted copy of the release. When using the archive, check the hash against the one received from a trusted source before extraction. If you already have the source tree, start in its root and skip extraction.

```sh
sha256sum -c polka-source.tar.gz.sha256 &&
mkdir polka-install &&
tar -xzf polka-source.tar.gz -C polka-install &&
cd polka-install/polka
```

## 2. Run the preflight and installer

The following check starts no services. Resolve every error before proceeding. Choose an IPv4 address assigned to this server and reachable from the pilot devices.

```sh
sh infra/server/up.sh --check &&
ip -4 -o addr show
```

Replace `192.0.2.10` with the **actual server IPv4 address**. The default HTTPS port is 443. To use 8445, append `8445` to the second command on the first run.

```sh
SERVER_IP=192.0.2.10
sh infra/server/up.sh "$SERVER_IP"
```

The installer generates credentials in `.env`, builds images, creates storage, applies migrations and starts the services. It records the address and ports in `.local/server/settings`. Keep both paths private, including on failure. If startup fails, correct the reported problem and repeat with the same address. Never delete volumes to repeat setup.

The final lines print the HTTPS URL, certificate location and SSH tunnel instructions. Inspect the certificate fingerprint and service status.

```sh
openssl x509 -in .local/server/polka-root.crt -noout -subject -dates -fingerprint -sha256
docker ps --filter label=com.docker.compose.project=polka --format '{{.Names}} {{.Status}}'
```

Caddy issues the site certificate from its own local CA. Verify the SHA-256 fingerprint with the administrator over a trusted channel. Distribute **only** the public `.local/server/polka-root.crt` through your approved device management process. Open the exact printed HTTPS URL from a second computer. Stop if the certificate warning persists.

## 3. Create the first application administrator

Replace the three example values. Use an address whose ownership you verified. The command creates the initial organization and reserves the first Polka administrator role for that verified email. It does not set a password.

```sh
sh infra/server/superuser.sh --email admin@example.org --name "Pilot Admin" --organization "Example Studio"
```

1. On your computer, open the SSH tunnel printed by the installer. This example uses the default Keycloak admin port. Replace the SSH user and server IP. If the port was changed, use the actual value at both ends.

```sh
ssh -N -L 127.0.0.1:8180:127.0.0.1:8180 admin@192.0.2.10
```

2. Keep the tunnel open. Visit `http://127.0.0.1:8180/admin/master/console/#/polka-dev` on your computer. Read `KC_BOOTSTRAP_ADMIN_USERNAME` and `KC_BOOTSTRAP_ADMIN_PASSWORD` from the server’s private `.env` using an authorized method. Keep these credentials separate from the Polka account.
3. Select **polka-dev**. The server keeps this realm name for compatibility. It starts without demo users. Under **Users → Add user**, enter a unique username and the same email as above. Enable **Email verified** only after ownership has been checked.
4. Under **Credentials → Set password**, set a temporary password and deliver it privately. Use the site’s HTTPS URL to sign in, change the password, set up an authenticator and store the recovery codes securely. Confirm that **Administration** is visible. Close the SSH tunnel after use.
5. Sign out and try the old temporary password once. It must fail. If password replacement or second-factor enrollment was skipped, pause the rollout and review the realm’s required actions and authentication flows.

## 4. Accept the installation

- Create an ordinary second account or follow the [AD pilot](directory.md). Confirm the user cannot open an unrelated project. Invite them to a sample project, assign a task and verify that **My work** shows it.
- Edit the same document from two browsers. Upload a harmless test attachment and wait for scanning. Confirm that a nonmember cannot download it.
- Test the [mail and monitoring checklist](operations.md) and [restore from an independent backup](recovery.md). Record the results before moving company data.

**Local files to protect** include `.env`, `.local/server/`, backups, logs, certificate material and any extra Compose files. Never paste the output of an unfiltered `docker compose config` or `docker inspect` into an issue.

---

Next → [Active Directory](directory.md)
