"""Existing PV semantics checked only against synthetic in-memory visitors."""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from server import Database, SHANGHAI
from wcal_overview import _page_visits
from test_overview import SECRET

NOW=datetime(2026,12,18,14,30,tzinfo=SHANGHAI)
TODAY=NOW.date()

def visit(conn, key, moment, path="/", account=None):
    conn.execute(
        """INSERT INTO access_events(visitor_hash,ip_address,path,user_id,user_agent,occurred_at)
           VALUES(?,?,?,?,?,?)""",
        (f"synthetic-secret-{key}", "192.0.2.111", path, account, "fixture only", moment.astimezone(timezone.utc).isoformat()),
    )

class PageVisitOverviewTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.db = Database(Path(self.home.name) / "synthetic-traffic.sqlite3",SECRET)

    def tearDown(self):
        self.home.cleanup()

    def compare_daily(self, aggregate, days):
        with patch("server.datetime", wraps=datetime) as wall:
            wall.now.return_value = NOW
            old = self.db.admin_visit_analytics(days)["daily"]
        shown = {d["date"]: d["count"] for d in aggregate["daily"]}
        self.assertEqual(len(old),len(shown) if days is None else days)
        self.assertEqual([shown.get(d["date"],0) for d in old],[d["visits"] for d in old])

    def test_pv_matches_prior_aggregate_and_daily_ranges(self):
        with self.db.connect() as conn:
            midnight=NOW.replace(hour=0,minute=0)
            visit(conn,0, midnight - timedelta(minutes=1))
            for i in range(12):
                visit(conn,i, midnight + timedelta(minutes=i), "/data" if i%2 else "/", 960 if i%3==0 else None)
            for i in range(4):
                visit(conn,1, midnight+timedelta(minutes=90+i))
            # Different cases separate 7 local days from rolling 168h, plus the 30-day cutoff.
            visit(conn,80, NOW-timedelta(days=7,seconds=1))
            visit(conn,81, NOW-timedelta(days=7))
            visit(conn,82, midnight-timedelta(days=29))
            visit(conn,83, midnight-timedelta(days=30))
            visit(conn,84, midnight-timedelta(days=45))
            data=_page_visits(conn,TODAY,SHANGHAI,NOW)
        with patch("server.utc_now",return_value=NOW.astimezone(timezone.utc)):
            legacy = self.db.admin_dashboard()["stats"]
        self.assertEqual(data["total"], legacy["totalVisits"])
        self.assertEqual(data["today"], legacy["visitsToday"])
        self.assertEqual(data["rolling7d"], legacy["visits7d"])
        self.assertEqual(data["rolling7dVisitorEstimate"],{"status":"ok","count":legacy["uniqueVisitors7d"]})
        self.assertEqual((data["today"],data["rolling7d"],data["total"]),(16,18,22))
        for days in (7,30,None):
            self.compare_daily(data, days)
        payload=json.dumps(data)
        for token in ("192.0.2.111","synthetic-secret","userId","visitorHash","/data","fixture only"):
            self.assertNotIn(token,payload)

    def test_tiny_uv_suppressed_even_with_many_repeat_views(self):
        with self.db.connect() as conn:
            for i in range(22):
                visit(conn,i%4,NOW-timedelta(seconds=i))
            data=_page_visits(conn,TODAY,SHANGHAI,NOW)
        self.assertEqual(data["rolling7d"],22)
        self.assertEqual(data["rolling7dVisitorEstimate"],{"status":"unavailable"})
