"""Synthetic aggregate-only AI analytics coverage. No model or production data."""
import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from server import Database
from wcal_overview import _ai_analytics, MIN_GROUP

TODAY = date(2026, 12, 28)

class AiAnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.db = Database(Path(self.home.name) / "test.sqlite3", "synthetic-ai-analytics-secret-32chars")
    def tearDown(self):
        self.home.cleanup()
    def test_historical_attempts_not_successes_and_new_counts(self):
        with self.db.connect() as c:
            c.execute("UPDATE ai_success_meta SET started_at='2026-12-28T02:00:00+00:00'")
            a = _ai_analytics(c,TODAY)
        self.assertEqual(a["success"]["total"]["status"], "no_data")
        with patch("server.local_today", return_value=TODAY-timedelta(days=4)):
            for i in range(20):
                self.db.consume_ai_daily_quota(f"synthetic:{i}")
        with patch("server.local_today", return_value=TODAY):
            for i in range(12):
                self.db.consume_ai_daily_quota(f"synthetic:{i}")
                self.db.record_ai_success(f"synthetic:{i}")
                self.db.record_ai_success(f"synthetic:{i}")
            # quota alone (failed/unfinished) is not a successful response
            self.db.consume_ai_daily_quota("synthetic:19")
        with self.db.connect() as c:
            a = _ai_analytics(c,TODAY)
            self.assertEqual(a["attempts"]["sevenDays"]["times"],33)
            self.assertEqual(a["attempts"]["sevenDays"]["subjects"],20)
            self.assertEqual(a["success"]["sevenDays"]["times"],24)
            self.assertEqual(a["success"]["sevenDays"]["subjects"],12)
            self.assertTrue(a["success"]["sevenDays"]["partial"])
            self.assertEqual(a["success"]["total"]["times"],24)
            self.assertEqual(a["success"]["distribution"]["sample"],12)
            self.assertNotIn("synthetic:",json.dumps(a))
    def test_report_evidence_only_and_small_groups(self):
        with self.db.connect() as c:
            for i in range(30):
                c.execute("""INSERT INTO users(passcode_lookup, passcode_salt, passcode_hash, created_at, updated_at, ai_report_generated_at)
                    VALUES(?, 'fake','fake', '2026-12-01', '2026-12-01',?)""",
                    (f"demo-{i}", "2026-12-02" if i < 12 else None))
            for i in range(30):
                c.execute("""INSERT INTO local_clients(client_uid,created_at,updated_at,ai_report_json)
                    VALUES(?,'2026-12-01','2026-12-01',?)""",(f"local-{i}", "synthetic-no-content" if i<10 else None))
            c.execute("INSERT INTO local_client_links(client_uid,user_id,linked_at) VALUES('local-0',1,'2026-12-03')")
            a = _ai_analytics(c,TODAY)
        self.assertEqual(a["accounts"],{"status":"ok","total":30,"withReport":12,"rate":40.0})
        self.assertEqual(a["localClients"]["status"],"protected")
        self.assertEqual(a["allKnown"],{"status":"ok","total":59,"withReport":21,"rate":35.6})
        self.assertEqual(a["observedAccounts"]["status"],"no_data")
        self.assertNotIn("synthetic-no-content",json.dumps(a))
    def test_retention_keeps_lifetime_counts_and_discards_old_subjects(self):
        with patch("server.local_today",return_value=TODAY-timedelta(days=45)):
            self.db.record_ai_success("old-id")
        with patch("server.local_today",return_value=TODAY):
            for i in range(MIN_GROUP):
                self.db.record_ai_success(f"new-{i}")
        with self.db.connect() as c:
            a=_ai_analytics(c,TODAY)
            self.assertEqual(a["success"]["total"]["times"], MIN_GROUP+1)
            self.assertEqual(a["success"]["thirtyDays"]["times"],MIN_GROUP)
            self.assertEqual(c.execute("SELECT COUNT(*) FROM ai_success_subject_daily").fetchone()[0],MIN_GROUP)
