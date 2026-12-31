# Operate and update Polka

**English** · [Русский](operations.ru.md) · [简体中文](operations.zh-CN.md) · [Back to Polka](../../README.md)

[System guide](index.md) · [Server setup](server.md) · [Active Directory](directory.md) · **Day-to-day operations** · [Backup and recovery](recovery.md)

Run commands from the installed release directory as the authorized operator. These examples target the server Compose project `polka`. Keep production credentials and health reports outside the repository.

## Daily checks

```sh
docker ps --filter label=com.docker.compose.project=polka --format '{{.Names}} {{.Status}}'
python3 -B scripts/ops/health.py --project polka --check-only
```

Look for `"ok": true`. Check any service listed in `faults`. After startup, allow the worker to report its first queue metrics and repeat the check. A successful process check cannot confirm mail delivery, fresh antivirus signatures or backup usability.

| Signal | What to check |
| --- | --- |
| `worker`, `outbox_stale` or `outbox_backlog` | Check the worker, PostgreSQL and available disk space. Confirm the age of the oldest queued item falls |
| `outbox_quarantine` or `scheduled_job_failed` | Inspect the failing job privately. Confirm whether an external action already succeeded before retrying |
| `clamav` or attachments stay pending | Check scanner readiness and definition updates. Test a harmless file. Keep pending files quarantined |
| `backup_missing`, `backup_invalid` or `backup_stale` | Check the signed copy on the independent store and its receipt. Run the [recovery procedure](recovery.md) |
| `probe_unavailable` | Check the Docker host and permissions from another machine. Missing telemetry cannot establish recovery |

## Configure application email

Use the private `.env` on the server. Replace these examples with the approved relay and a bare sender address. Keep the file readable only by the installation owner. Edit existing keys in place.

```dotenv
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_FROM=polka@example.org
SMTP_SECURE=0
```

For authenticated relays, add both `SMTP_USER` and `SMTP_PASSWORD` using a secure editor. Use literal values without spaces, quotes, `#`, `$` or backslashes. For mandatory STARTTLS on 587 use `SMTP_SECURE=0`. For implicit TLS on 465 use `SMTP_SECURE=1`. Check that the host matches the certificate and the issuing CA is trusted by both the worker and Keycloak. Arrange a maintenance window, then reapply the settings.

```sh
sh infra/server/up.sh
```

Test a Keycloak account action, a project invitation and a notification to a consenting pilot user. Check the sender, language, HTTPS destination and receipt. Confirm that the invitation opens the correct account flow. If mail is missing, check the relay, address verification, notification preferences and worker state. Without a configured relay, use the app inbox. A queued event does not guarantee delivery.

## Which language will people see?

| Message or file | Language selection |
| --- | --- |
| Invitations | The verified recipient’s preference, then the inviter’s language, then English. Expiry is in UTC. The project name stays out of the email |
| Application notifications | The recipient’s explicit preference or, in automatic mode, the last supported browser language saved for that account. The fallback is English. Task titles and discussion content stay inside Polka |
| Keycloak account actions, verification and recovery | The locale selected by Keycloak for that user or sign-in flow. The realm default is English. Changing the Polka profile alone does not immediately change the identity provider’s locale |
| CSV, JSON and Markdown | **File language** starts with the current interface language. Select another one before starting the job. Existing files retain the language used to create them |
| On-call alerts | The operator’s `language` setting below. Machine-readable fault names remain stable |

For tasks, open the project actions menu and choose **Export tasks…**. CSV translates built-in column labels and standard values. JSON keeps identifiers and stored values and adds `language`, `labels` and localized `warnings`. Markdown keeps the author’s text. Review warnings about unsupported content. Exports are for sharing selected data. Use a [backup](recovery.md) for complete recovery.

## Optional on-call email

Use Python 3.11+ and a private directory outside the source tree. Store `monitor.json` with permissions `0600` in a `0700` directory owned by the operator. Replace all example paths and addresses. Match the age threshold to your actual offsite schedule. The monitor has **its own** SMTP configuration. Add `user` and `password` together under `smtp` only if needed. Supported languages are `en`, `ru` and `zh-CN`. Existing configurations without a language continue in Russian.

```json
{
  "site": "polka-pilot",
  "language": "en",
  "backup_receipt": "/opt/polka/.local/recovery/offsite.json",
  "max_backup_age_minutes": 15,
  "smtp": {
    "host": "smtp.example.org",
    "port": 587,
    "tls": "starttls",
    "sender": "monitor@example.org",
    "recipient": "oncall@example.org"
  }
}
```

```sh
python3 -B scripts/ops/health.py --monitor-config /var/lib/polka-monitor/monitor.json --check-only
```

This reads health and backup status without sending or recording alerts. Confirm the recipient with the on-call team before enabling delivery. Schedule the command without `--check-only` at the agreed interval. Monitor the host independently. A process on a powered-off host cannot send an alert.

## Upgrade and rollback

1. Plan downtime. Record the current release, image IDs, configuration, extra Compose files and certificates. Verify a fresh independent [backup](recovery.md) and a restore drill. Keep the prior release available.
2. Use the same installation directory with its original `.env` and `.local/`. Replace release files from a verified package. Stop if the installer detects a legacy Keycloak file database. It requires a separate [offline identity migration](../runbooks/server-install.md) before the ordinary upgrade.
3. Upgrade the application, worker, collaboration service and Keycloak theme as one release. The installer rebuilds images, closes the public endpoint during migration and applies new database changes. `0052_profile_language.sql` adds automatic profile language. `0053_delivery_language.sql` stores the browser hint and the export language. Never edit applied migrations.

```sh
sh infra/server/up.sh --check &&
sh infra/server/up.sh
```

4. Verify sign-in, a second factor, permission boundaries, live editing, scanning, email and downloads. Confirm the saved language in a different browser. Recheck [directory access](directory.md) if enabled.
5. For a planned stop, use `sh infra/server/stop.sh`. To resume, run `sh infra/server/up.sh` from the same directory. On a failed upgrade, keep the endpoint closed. Only roll back the application alone after verifying schema compatibility. Otherwise restore a consistent release and data snapshot in isolation before switching traffic.

---

Next → [Backup and recovery](recovery.md)
