"""Private alert state and verified SMTP transport for the local Compose probe."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import format_datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import stat
import tempfile


QUEUE_FAULTS = {"outbox_stale", "outbox_backlog", "outbox_quarantine", "scheduled_job_failed"}
BACKUP_FAULTS = {"backup_missing", "backup_invalid", "backup_stale", "backup_clock"}

# Keep fault identifiers stable. Operators use them to match the health probe and runbook.
ALERT_TEXT = {
    "ru": {
        "brand": "ПОЛКА", "alert": "Авария", "recovery": "Восстановление", "site": "Установка",
        "new": "Новые", "resolved": "Устранены", "transient": "Возникли и устранены до доставки",
        "active": "Активны", "age": "Возраст внешней копии · {} с",
    },
    "en": {
        "brand": "Polka", "alert": "Incident", "recovery": "Recovered", "site": "Installation",
        "new": "New", "resolved": "Resolved", "transient": "Started and resolved before delivery",
        "active": "Active", "age": "Offsite backup age · {} s",
    },
    "zh-CN": {
        "brand": "波尔卡", "alert": "故障告警", "recovery": "服务已恢复", "site": "部署实例",
        "new": "新增故障", "resolved": "已解决", "transient": "邮件送达前已发生并解决",
        "active": "当前故障", "age": "距上次异地备份 · {} 秒",
    },
}


def private_json(path):
    if not path.is_absolute() or path.resolve() != path:
        raise ValueError("private path required")
    folder = path.parent.stat()
    if folder.st_uid != os.getuid() or folder.st_mode & 0o077:
        raise ValueError("private directory required")
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, encoding="utf-8") as file:
        info = os.fstat(descriptor)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or info.st_size > 65536):
            raise ValueError("private file required")
        value = json.load(file)
    if not isinstance(value, dict):
        raise ValueError("JSON object required")
    return value


def read_config(path):
    config = private_json(path)
    if set(config) - {"site", "language", "backup_receipt", "max_backup_age_minutes", "smtp"}:
        raise ValueError("unknown configuration option")
    if "language" in config and (not isinstance(config["language"], str) or config["language"] not in ALERT_TEXT):
        raise ValueError("invalid alert language")
    if not re.fullmatch(r"[a-zA-Z0-9._-]{1,63}", config["site"]):
        raise ValueError("invalid site")
    if not Path(config["backup_receipt"]).is_absolute():
        raise ValueError("absolute receipt path required")
    minutes = config.get("max_backup_age_minutes", 15)
    if type(minutes) is not int or minutes <= 0:
        raise ValueError("positive age required")
    smtp = config["smtp"]
    if not isinstance(smtp, dict) or set(smtp) - {
        "host", "port", "tls", "sender", "recipient", "user", "password", "ca_file"
    }:
        raise ValueError("invalid SMTP configuration")
    if smtp["tls"] not in ("starttls", "implicit") or not re.fullmatch(r"[a-zA-Z0-9.-]+", smtp["host"]):
        raise ValueError("SMTP host and TLS required")
    if type(smtp["port"]) is not int or not 1 <= smtp["port"] <= 65535:
        raise ValueError("invalid port")
    for key in ("sender", "recipient"):
        address = smtp[key]
        if (not isinstance(address, str) or not address.isascii()
                or not re.fullmatch(r"[^\s,<>@]+@[a-zA-Z0-9.-]+", address)
                or Address(addr_spec=address).addr_spec != address):
            raise ValueError("single mailbox required")
    if "user" in smtp or "password" in smtp:
        for key in ("user", "password"):
            if not isinstance(smtp[key], str) or not smtp[key] or not smtp[key].isascii():
                raise ValueError("SMTP credentials incomplete")
    if "ca_file" in smtp and not Path(smtp["ca_file"]).is_absolute():
        raise ValueError("absolute CA path required")
    return config


def backup_status(config, project, now):
    try:
        receipt = private_json(Path(config["backup_receipt"]))
        snapshot = datetime.fromisoformat(receipt["snapshot_at"])
        completed = datetime.fromisoformat(receipt["completed_at"])
        if (receipt["format"] != "polka-offsite-v1" or receipt["source_project"] != project
                or not re.fullmatch(r"[0-9a-f]{64}", receipt["archive_sha256"])
                or type(receipt["archive_size"]) is not int or receipt["archive_size"] <= 0
                or snapshot.utcoffset() != timedelta(0) or completed.utcoffset() != timedelta(0)):
            return "backup_invalid", None
    except FileNotFoundError:
        return "backup_missing", None
    except (OSError, ValueError, TypeError, KeyError, RuntimeError):
        return "backup_invalid", None
    if not snapshot <= completed <= now:
        return "backup_clock", None
    age = (now - snapshot).total_seconds()
    fault = "backup_stale" if age > config.get("max_backup_age_minutes", 15) * 60 else None
    return fault, int(age)


def store(path, state):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            json.dump(state, file)
            file.flush()
            os.fsync(file.fileno())
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


@contextmanager
def locked(directory):
    descriptor = os.open(directory, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(descriptor)


def send(smtp, subject, body, message_id):
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = smtp["sender"]
    message["To"] = smtp["recipient"]
    message["Date"] = format_datetime(datetime.now(timezone.utc))
    message["Message-ID"] = f"<{message_id}@{smtp['sender'].split('@')[1]}>"
    message.set_content(body, cte="quoted-printable")
    context = ssl.create_default_context(cafile=smtp.get("ca_file"))
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if smtp["tls"] == "implicit":
        connection = smtplib.SMTP_SSL(smtp["host"], smtp["port"], timeout=10, context=context)
    else:
        connection = smtplib.SMTP(smtp["host"], smtp["port"], timeout=10)
    try:
        if smtp["tls"] == "starttls":
            connection.starttls(context=context)
        if "user" in smtp:
            connection.login(smtp["user"], smtp["password"])
        connection.send_message(message)
    finally:
        connection.close()


def notify(config, directory, project, result):
    smtp = config["smtp"]
    identity = [project, config["site"], smtp["recipient"]]
    digest = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
    path = directory / f"alerts-{digest}.json"
    try:
        state = private_json(path)
    except FileNotFoundError:
        state = {"sent": [], "observed": [], "sequence": 0}
    for name in ("sent", "observed"):
        if not isinstance(state[name], list) or not all(re.fullmatch(r"[a-z_]+", item) for item in state[name]):
            raise ValueError("invalid alert state")
    if type(state["sequence"]) is not int or state["sequence"] < 0:
        raise ValueError("invalid sequence")
    sent = set(state["sent"])
    observed = set(state["observed"])
    current = set(result["faults"])
    if "probe_unavailable" in current:
        current.update((sent | observed) - BACKUP_FAULTS)
    elif "outbox_metrics_missing" in current:
        current.update((sent | observed) & QUEUE_FAULTS)
    if current == sent and not observed:
        return "unchanged"
    new = current - sent
    recovered = sent - current
    transient = observed - sent - current
    text = ALERT_TEXT[config.get("language", "ru")]
    status = text["alert" if current else "recovery"]
    subject = f"{text['brand']} · {config['site']} · {status}"
    lines = [f"{text['site']} {config['site']} · {project}"]
    for key, codes in (("new", new), ("resolved", recovered), ("transient", transient), ("active", current)):
        if codes:
            lines.append(f"{text[key]} · {', '.join(sorted(codes))}")
    if result.get("backupAgeSeconds") is not None:
        lines.append(text["age"].format(result["backupAgeSeconds"]))
    state["observed"] = sorted(observed | current)
    store(path, state)
    transition = [digest, state["sequence"], sorted(current), state["observed"]]
    message_id = hashlib.sha256(json.dumps(transition).encode()).hexdigest()
    try:
        send(smtp, subject, "\n".join(lines), message_id)
    except (OSError, ValueError):
        result["ok"] = False
        result["faults"].append("notification_failed")
        return "failed"
    store(path, {"sent": sorted(current), "observed": [], "sequence": state["sequence"] + 1})
    return "sent"
