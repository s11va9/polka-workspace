import contextlib
from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser
import io
import json
import os
from pathlib import Path
import socketserver
import ssl
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

from scripts.ops import alerts, health


class MailRelay(socketserver.BaseRequestHandler):
    def handle(self):
        connection = self.request
        connection.settimeout(4)
        try:
            if self.server.mode == "implicit":
                connection = self.server.context.wrap_socket(connection, server_side=True)
            connection.sendall(b"220 local.test\r\n")
            with contextlib.ExitStack() as stack:
                reader = stack.enter_context(connection.makefile("rb"))
                while line := reader.readline():
                    command = line.split()[0].upper()
                    secure = isinstance(connection, ssl.SSLSocket)
                    if command == b"EHLO":
                        capability = b"AUTH PLAIN" if secure else b"STARTTLS"
                        if self.server.mode == "plain":
                            capability = b"HELP"
                        connection.sendall(b"250-local.test\r\n250 " + capability + b"\r\n")
                    elif command == b"STARTTLS" and not secure and self.server.mode == "starttls":
                        connection.sendall(b"220 Ready\r\n")
                        connection = self.server.context.wrap_socket(connection, server_side=True)
                        reader = stack.enter_context(connection.makefile("rb"))
                    elif not secure:
                        self.server.plaintext_attempt = True
                        connection.sendall(b"530 TLS required\r\n")
                    elif command == b"AUTH":
                        self.server.logins += 1
                        connection.sendall(b"235 OK\r\n")
                    elif command in (b"MAIL", b"RCPT"):
                        connection.sendall(b"250 OK\r\n")
                    elif command == b"DATA":
                        connection.sendall(b"354 Ready\r\n")
                        payload = bytearray()
                        while data := reader.readline():
                            if data == b".\r\n":
                                break
                            payload.extend(data)
                        message = BytesParser(policy=policy.default).parsebytes(payload)
                        self.server.attempts.append(message["Message-ID"])
                        if self.server.reject:
                            connection.sendall(b"451 simulated_private_failure\r\n")
                        else:
                            self.server.messages.append(message)
                            connection.sendall(b"250 queued\r\n")
                    elif command == b"RSET":
                        connection.sendall(b"250 OK\r\n")
                    else:
                        connection.sendall(b"500 Unknown\r\n")
        except (ssl.SSLError, ConnectionError):
            pass
        finally:
            connection.close()


def write_private(path, value):
    path.write_text(json.dumps(value), encoding="utf-8")
    path.chmod(0o600)


class MonitorTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.directory = Path(scratch.name).resolve()
        self.path = self.directory / "monitor.json"
        self.receipt = self.directory / "offsite.json"
        self.config = {
            "site": "test",
            "backup_receipt": str(self.receipt),
            "smtp": {"host": "127.0.0.1", "port": 465, "tls": "implicit",
                     "sender": "monitor@example.test", "recipient": "oncall@example.test",
                     "user": "test-user", "password": os.urandom(16).hex()},
        }
        write_private(self.path, self.config)
        self.now = datetime.now(timezone.utc)
        self.record = {
            "format": "polka-offsite-v1",
            "source_project": "polka",
            "snapshot_at": (self.now - timedelta(seconds=5)).isoformat(),
            "completed_at": self.now.isoformat(),
            "archive_sha256": "a" * 64,
            "archive_size": 1024,
        }
        write_private(self.receipt, self.record)

    @contextlib.contextmanager
    def relay(self, mode, san="IP:127.0.0.1"):
        certificate = self.directory / "test.pem"
        key = self.directory / "test.key"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=localhost", "-addext", f"subjectAltName={san}",
                        "-keyout", str(key), "-out", str(certificate)], check=True, capture_output=True)
        with socketserver.TCPServer(("127.0.0.1", 0), MailRelay) as server:
            server.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            server.context.load_cert_chain(certificate, key)
            server.mode = mode
            server.messages = []
            server.attempts = []
            server.reject = False
            server.plaintext_attempt = False
            server.logins = 0
            self.config["smtp"].update(port=server.server_address[1], tls=mode, ca_file=str(certificate))
            write_private(self.path, self.config)
            thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
            thread.start()
            try:
                yield server
            finally:
                server.shutdown()
                thread.join()

    def run_monitor(self, *faults, check_only=False):
        result = {"ok": not faults, "faults": list(faults)}
        args = ["--monitor-config", str(self.path)]
        if check_only:
            args.append("--check-only")
        output = io.StringIO()
        with patch.object(health, "inspect", return_value=result), contextlib.redirect_stdout(output):
            status = health.main(args)
        self.assertNotIn(self.config["smtp"]["password"], output.getvalue())
        self.assertNotIn("simulated_private_failure", output.getvalue())
        return status, json.loads(output.getvalue())

    def test_receipt_uses_snapshot_age_and_rejects_nonmatching_or_invalid_receipts(self):
        self.receipt.unlink()
        self.assertEqual(self.run_monitor(check_only=True)[1]["faults"], ["backup_missing"])
        for changes, fault in (
            ({"snapshot_at": (self.now - timedelta(minutes=15)).isoformat()}, None),
            ({"snapshot_at": (self.now - timedelta(minutes=16)).isoformat()}, "backup_stale"),
            ({"format": "unknown"}, "backup_invalid"),
            ({"source_project": "polka-dev"}, "backup_invalid"),
            ({"archive_size": 0}, "backup_invalid"),
            ({"archive_sha256": "partial"}, "backup_invalid"),
            ({"snapshot_at": self.now.date().isoformat()}, "backup_invalid"),
            ({"snapshot_at": (self.now + timedelta(seconds=1)).isoformat()}, "backup_clock"),
            ({"completed_at": (self.now + timedelta(seconds=1)).isoformat()}, "backup_clock"),
        ):
            with self.subTest(changes=changes):
                write_private(self.receipt, {**self.record, **changes})
                self.assertEqual(alerts.backup_status(self.config, "polka", self.now)[0], fault)
        self.config["max_backup_age_minutes"] = 20
        write_private(self.receipt, {**self.record, "snapshot_at": (self.now - timedelta(minutes=16)).isoformat()})
        self.assertEqual(alerts.backup_status(self.config, "polka", self.now), (None, 960))
        self.receipt.write_text("invalid")
        self.assertEqual(self.run_monitor(check_only=True)[1]["faults"], ["backup_invalid"])

    def test_private_files_lock_and_smtp_configuration(self):
        self.path.chmod(0o644)
        self.assertEqual(self.run_monitor()[0], 3)
        for change in ({"tls": "plain"}, {"port": 0}, {"recipient": "a@b.test\r\nBcc: other@c.test"}):
            write_private(self.path, {**self.config, "smtp": {**self.config["smtp"], **change}})
            self.assertEqual(self.run_monitor()[1]["faults"], ["monitor_config_invalid"])
        write_private(self.path, self.config)
        with alerts.locked(self.directory):
            self.assertEqual(self.run_monitor()[1]["faults"], ["monitor_busy"])
        self.assertEqual(self.run_monitor("worker", check_only=True)[0], 2)
        self.assertFalse(list(self.directory.glob("alerts-*.json")))

    def test_alert_languages_preserve_machine_codes_and_deduplication(self):
        examples = (
            ("en", "Incident", "New", "Recovered", "Offsite backup age"),
            ("zh-CN", "故障告警", "新增故障", "服务已恢复", "距上次异地备份"),
            ("ru", "Авария", "Новые", "Восстановление", "Возраст внешней копии"),
        )
        with patch.object(alerts, "send") as send:
            for language, incident, new, recovery, age in examples:
                with self.subTest(language=language):
                    write_private(self.path, {**self.config, "language": language})
                    self.assertEqual(self.run_monitor("worker")[1]["notification"], "sent")
                    _, subject, body, _ = send.call_args.args
                    self.assertIn(incident, subject)
                    self.assertIn(new + " · worker", body)
                    self.assertIn(age, body)
                    write_private(self.path, {**self.config, "language": "ru" if language == "en" else "en"})
                    self.assertEqual(self.run_monitor("worker")[1]["notification"], "unchanged")
                    write_private(self.path, {**self.config, "language": language})
                    self.assertEqual(self.run_monitor()[1]["notification"], "sent")
                    self.assertIn(recovery, send.call_args.args[1])
                    self.assertIn("worker", send.call_args.args[2])
            self.assertEqual(send.call_count, 6)

    def test_invalid_alert_language_fails_before_delivery(self):
        with patch.object(alerts, "send") as send:
            for language in ("cn", "EN", "en\n", [], 1, None):
                write_private(self.path, {**self.config, "language": language})
                self.assertEqual(self.run_monitor()[1]["faults"], ["monitor_config_invalid"])
            send.assert_not_called()

    def test_missing_telemetry_never_reports_false_resolution(self):
        with patch.object(alerts, "send") as send:
            self.run_monitor("outbox_backlog")
            self.run_monitor("outbox_metrics_missing")
            self.assertNotIn("Устранены", send.call_args.args[2])
            self.run_monitor("probe_unavailable")
            self.assertNotIn("Устранены", send.call_args.args[2])
            self.run_monitor()
            self.assertIn("Восстановление", send.call_args.args[1])

    def test_docker_failure_is_reported_without_internal_details(self):
        output = io.StringIO()
        with patch.object(health, "docker", side_effect=OSError("private")), patch.object(alerts, "send") as send:
            with contextlib.redirect_stdout(output):
                self.assertEqual(health.main(["--monitor-config", str(self.path)]), 2)
            self.assertEqual(json.loads(output.getvalue())["faults"], ["probe_unavailable"])
            self.assertIn("probe_unavailable", send.call_args.args[2])
            self.assertNotIn("private", output.getvalue() + send.call_args.args[2])

    def test_translated_mail_reaches_the_local_tls_receiver(self):
        with self.relay("starttls") as server:
            for language, incident, recovery in (
                ("en", "Incident", "Recovered"), ("ru", "Авария", "Восстановление"),
                ("zh-CN", "故障告警", "服务已恢复"),
            ):
                with self.subTest(language=language):
                    write_private(self.path, {**self.config, "language": language})
                    self.assertEqual(self.run_monitor("worker")[1]["notification"], "sent")
                    self.assertIn(incident, server.messages[-1]["Subject"])
                    self.assertIn("worker", server.messages[-1].get_content())
                    self.assertEqual(self.run_monitor()[1]["notification"], "sent")
                    self.assertIn(recovery, server.messages[-1]["Subject"])
            self.assertEqual(len(server.messages), 6)

    def test_starttls_delivery_deduplication_and_recovery(self):
        with self.relay("starttls") as server:
            self.assertEqual(self.run_monitor()[0], 0)
            self.receipt.unlink()
            self.assertEqual(self.run_monitor("worker")[1]["notification"], "sent")
            self.assertEqual(self.run_monitor("worker")[1]["notification"], "unchanged")
            self.assertEqual(self.run_monitor()[0], 2)
            write_private(self.receipt, self.record)
            self.assertEqual(self.run_monitor()[1]["notification"], "sent")
            self.assertEqual(self.run_monitor()[1]["notification"], "unchanged")
            self.assertEqual(len(server.messages), 3)
            self.assertEqual(server.logins, 3)
            self.assertEqual(server.messages[0]["To"], "oncall@example.test")
            self.assertIn("backup_missing", server.messages[0].get_content())
            self.assertIn("Устранены · worker", server.messages[1].get_content())
            self.assertIn("Восстановление", server.messages[2]["Subject"])
            for message in server.messages:
                self.assertNotIn(self.config["smtp"]["password"], message.as_string())
            self.assertFalse(server.plaintext_attempt)
            state = next(self.directory.glob("alerts-*.json"))
            self.assertEqual(state.stat().st_mode & 0o777, 0o600)

    def test_implicit_tls_rejection_retries_and_keeps_short_incidents(self):
        with self.relay("implicit") as server:
            server.reject = True
            self.assertEqual(self.run_monitor("outbox_quarantine")[0], 3)
            server.reject = False
            self.assertEqual(self.run_monitor("outbox_quarantine")[1]["notification"], "sent")
            self.assertEqual(server.attempts[0], server.attempts[1])
            server.reject = True
            self.assertEqual(self.run_monitor("outbox_quarantine", "api")[0], 3)
            server.reject = False
            self.assertEqual(self.run_monitor()[0], 0)
            self.assertIn("Возникли и устранены до доставки · api", server.messages[-1].get_content())

    def test_untrusted_certificate_or_missing_starttls_sends_no_credentials(self):
        with self.relay("starttls") as server:
            self.config["smtp"].pop("ca_file")
            write_private(self.path, self.config)
            self.assertEqual(self.run_monitor("api")[1]["notification"], "failed")
            server.mode = "plain"
            self.assertEqual(self.run_monitor("api")[1]["notification"], "failed")
            self.assertFalse(server.plaintext_attempt)
            self.assertEqual(server.logins, 0)
            self.assertEqual(server.messages, [])

    def test_trusted_certificate_for_wrong_hostname_sends_no_credentials(self):
        with self.relay("implicit", san="DNS:wrong.example.test") as server:
            self.assertEqual(self.run_monitor("api")[1]["notification"], "failed")
            self.assertEqual(server.logins, 0)
            self.assertEqual(server.messages, [])
