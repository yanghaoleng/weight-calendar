"""Trend fixtures are generated here; no production data is read."""
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from server import Database
from test_overview import SECRET, new_id, record

TODAY = date(2026, 12, 14)  # Shanghai Monday; prior week ended yesterday.

class WeightTrendsTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.db = Database(Path(self.home.name) / "synthetic-trends.sqlite3", SECRET)

    def tearDown(self):
        self.home.cleanup()

    def trends(self, today=TODAY):
        with patch("server.local_today", return_value=today):
            return self.db.admin_overview()["weightTrends"]

    def test_paired_median_is_not_population_median_change_and_latest_wins(self):
        start = TODAY - timedelta(days=28)
        with self.db.connect() as conn:
            for i in range(10):
                u = new_id(conn, i)
                base = 40_000 if i < 5 else 90_000
                # Baseline is saved date ordering, not insertion or profile.
                record(conn, u, start+timedelta(days=12), 60_000 if i<5 else 81_000)
                record(conn, u, start+timedelta(days=8), 70_000)
                record(conn, u, start, base)
                record(conn, u, start-timedelta(days=1), 900_000)  # invalid baseline.
                record(conn, u, start+timedelta(days=13), 900_000) # invalid latest.
        trend = self.trends()
        # Median of [+50% * 5, -10% * 5] = +20%, not (70.5/65-1)*100.
        self.assertEqual(trend["relative"][0], dict(week=1,status="ok",median=20,sampleMin=10,sampleMax=19))
        week = [p for p in trend["calendar"] if p["start"] == (start+timedelta(days=7)).isoformat()][0]
        self.assertEqual(week, dict(start="2026-11-23",end="2026-11-29",status="ok",median=70.5,sampleMin=10,sampleMax=19))
        self.assertEqual(trend["relative"][1], dict(week=2,status="unavailable"))

    def test_boundary_missing_no_carry_and_samples_coarse(self):
        # Thu start. First follow-up finishes Wed; examine exact cutoff at Thurs.
        start = date(2026, 11, 19)
        with self.db.connect() as conn:
            for i in range(28):
                u = new_id(conn,i)
                record(conn,u,start,60_000)
                record(conn,u,start+timedelta(days=6),53_000) # not W1.
                record(conn,u,start+timedelta(days=7),60_000)
                record(conn,u,start+timedelta(days=13),66_000)
                if i < 9:
                    record(conn,u,start+timedelta(days=14),60_000) # W2 too small.
                if i < 11:
                    record(conn,u,start+timedelta(days=22),57_000) # W3 real samples.
        before = self.trends(start+timedelta(days=13))
        self.assertEqual(before["relative"][0],dict(week=1,status="unavailable"))
        day14 = self.trends(start+timedelta(days=14))
        self.assertEqual(day14["relative"][0],dict(week=1,status="ok",median=10,sampleMin=20,sampleMax=29))
        self.assertEqual(self.trends(start+timedelta(days=28))["relative"][1:3],[
             dict(week=2,status="unavailable"),dict(week=3,status="ok",median=-5,sampleMin=10,sampleMax=19)
        ])

    def test_complete_monday_weeks_odd_median_outliers_and_future(self):
        start = TODAY - timedelta(days=14)
        with self.db.connect() as conn:
            for i in range(11):
                u = new_id(conn,i)
                record(conn,u,start,60_000)
                record(conn,u,TODAY-timedelta(days=7),72_000)
                record(conn,u,TODAY-timedelta(days=1),350_000 if i==0 else 69_740 if i>=6 else 61_250)
                record(conn,u,TODAY,81_000) # excluded partial calendar week.
                record(conn,u,TODAY+timedelta(days=1),80_000)
                conn.execute("""INSERT INTO weight_records(user_id,record_date,weight_grams,created_at,updated_at)
                                VALUES (?, '2026-11-31', 350001, '', '')""",(u,))
        trend = self.trends()
        self.assertEqual(trend["relative"][0]["median"],16.2)
        self.assertEqual(trend["calendar"][0]["start"],"2026-09-21")
        self.assertEqual(trend["calendar"][-1],dict(start="2026-12-07",end="2026-12-13",status="ok",median=69.7,sampleMin=10,sampleMax=19))
        self.assertEqual(trend["calendar"][-1],self.trends(TODAY+timedelta(days=1))["calendar"][-1])

    def test_empty_output_is_fixed_and_contains_no_rows(self):
        trend=self.trends()
        self.assertEqual(len(trend["relative"]),12)
        self.assertEqual(len(trend["calendar"]),12)
        self.assertTrue(all(set(p)=={"week","status"} and p["status"]=="unavailable" for p in trend["relative"]))
        self.assertTrue(all(set(p)=={"start","end","status"} and p["status"]=="unavailable" for p in trend["calendar"]))
