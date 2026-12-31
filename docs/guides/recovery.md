# Back up Polka and rehearse a recovery

**English** · [Русский](recovery.ru.md) · [简体中文](recovery.zh-CN.md) · [Back to Polka](../../README.md)

[System guide](index.md) · [Server setup](server.md) · [Active Directory](directory.md) · [Day-to-day operations](operations.md) · **Backup and recovery**

The server procedure takes a **cold backup**. It briefly stops application services. Agree on a maintenance window, a tolerable loss of recent changes (RPO) and a maximum time to restore service (RTO). Test both on an independent machine before accepting real data. The example age limit of 15 minutes is a freshness check, not a measured recovery guarantee.

## What to preserve

- The local bundle includes application and identity database dumps for the current server profile, MinIO and Keycloak data, service settings and checksums. Treat the whole directory as confidential. An unfinished bundle without `manifest.json` is unusable.
- Save the matching source release, `.env`, `.local/server/`, Caddy state and certificates, additional Compose files and private CA configuration separately. Preserve the binding to the original identities. A native export of project tasks cannot restore these components.
- Keep an encrypted, signed copy outside the source host. Restrict deletion of older versions. Keep the decryption key separate from the source and from the archive. Plan for key rotation and a second authorized operator.

## 1. Check and create the local bundle

Use the installed release on the running source server. Record a harmless task number and value, a document edit and the checksum of a known clean attachment. The following check reads prerequisites without stopping services.

```sh
python3 scripts/backup/recovery.py backup polka --preflight-only
```

Proceed only after a pass. Notify users, allow pending edits to finish and stop any independent writers. Leave the normal services running for the backup script. The next command **interrupts service** and attempts to resume it afterwards.

```sh
umask 077
python3 scripts/backup/recovery.py backup polka --allow-live-stop
```

Set `BUNDLE` to the exact directory printed in the `bundle` field. Confirm `source_resumed` is true. Run both checks. If either fails, inspect the source before going further.

```sh
python3 scripts/backup/recovery.py verify-bundle "${BUNDLE:?}"
python3 -B scripts/ops/health.py --project polka --check-only
```

Sign in again and check the recorded task. Never fix an integrity error by rewriting the manifest. Keep the failed attempt private for diagnosis.

## 2. Transfer a protected copy

Use Linux with Python 3, `age`, OpenSSH, `util-linux` and Docker Compose on a compatible recovery host. The scripts use the matching release and the exact image IDs. Adapt paths and the age limit consistently. Shell expressions like `${BUNDLE:?}` stop execution if the required variable is empty.

1. Prepare an `age` identity on the receiving host. Store the private file at `/etc/polka/polka.agekey` with mode `0600` and share only its public recipient string with the source as `POLKA_RECIPIENT`.
2. On the source, use a dedicated OpenSSH Ed25519 signing key at `/etc/polka/polka-sign` with mode `0600`. Transfer the public key to the receiver through a separate trusted channel. Confirm its fingerprint independently.
3. Mount separate, protected storage. Create `/mnt/backup/polka` as a private operator-owned directory with mode `0700`. Verify that it is actually independent of the source disk. The following step packages the pinned images with the data, encrypts the archive and signs its index.

```sh
python3 scripts/backup/offsite.py publish polka "${BUNDLE:?}" \
  --destination /mnt/backup/polka --recipient "${POLKA_RECIPIENT:?}" \
  --signing-key /etc/polka/polka-sign --max-age-minutes 15
```

Record the `archive` path and confirm `verified`. The source monitor can check `.local/recovery/offsite.json`. On the receiving side, check the newest signed copy without decrypting it.

```sh
python3 scripts/backup/offsite.py verify polka /mnt/backup/polka --latest \
  --trusted-key /etc/polka/polka-sign.pub --max-age-minutes 15
```

Set `ARCHIVE` to the specific published directory as mounted on the recovery host. Use a clean recovery machine. The next command verifies and decrypts the selected archive and loads the captured images.

```sh
python3 scripts/backup/offsite.py receive polka "${ARCHIVE:?}" \
  --trusted-key /etc/polka/polka-sign.pub --identity /etc/polka/polka.agekey \
  --max-age-minutes 15
```

## 3. Restore into quarantine

Set `RESTORE_BUNDLE` to the receiving command’s `bundle` path. Choose an unused Compose project beginning with `polka-restore-` and a free `172.29.N.0/24` subnet (N from 1 to 254). Never target the original installation. Existing containers or volumes must cause a stop.

```sh
python3 scripts/backup/recovery.py restore "${RESTORE_BUNDLE:?}" polka-restore-drill \
  --subnet 172.29.32.0/24
```

The isolated environment has no published ports. The worker stays off, so queued messages and jobs remain paused. No sample data or schema upgrades run. The reported process-start time is only a partial timing. Use the private Compose path in the result and a controlled verification client inside the isolated network. Keep the environment disconnected from live email and directory services.

## 4. Record the result before any cutover

- Verify a local account and its second factor, the task number and value, a document after reconnect and the attachment checksum. Check that unauthorized accounts still cannot read the data.
- Compare the newest recovered marker against the original timestamp. Measure elapsed time through all checks. Record gaps, responsible person, release and test date without recording secrets.
- Keep the original site isolated from writes before enabling another copy. Plan HTTPS, DNS, approved directory access, SMTP and queued jobs separately. Review pending deliveries before any worker restart. The script performs no automatic cutover.

Keep the rejected or partial target isolated for diagnosis. Use a new target for retries. See the [backup implementation](../../scripts/backup/recovery.py), [offsite transfer](../../scripts/backup/offsite.py) and [monitor setup](operations.md).

---

Next → [System guide](index.md)
