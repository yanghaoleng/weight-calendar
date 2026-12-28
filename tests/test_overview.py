import http.client
import json
import sqlite3
import tempfile
import threading
import unittest
from datetime import date, datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from collections import Counter

from server import Database, SHANGHAI, SlidingRateLimiter, WeightCalendarHandler
from wcal_overview import MIN_GROUP, _ordered, _style_distribution, aggregate_overview

TODAY = date(2026, 12, 18)
SECRET = "synthetic-only-overview-secret-32-characters"

def stamp(d, hh=0, mm=0):
    return datetime.combine(d, datetime.min.time(), SHANGHAI).replace(hour=hh, minute=mm).astimezone(timezone.utc).isoformat()

def new_id(conn, i, height=161, theme="rose", font="system", sound=1):
    return conn.execute(
        """INSERT INTO users (passcode_lookup,passcode_salt,passcode_hash,height_cm,theme,font_style,sound_enabled,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)""",
        (f"synthetic-{i}", "test", "test", height, theme, font, sound, stamp(TODAY), stamp(TODAY)),
    ).lastrowid

def event(conn, uid, d, hh=0, mm=0, *, page="calendar", kind="page_view", local=None):
    conn.execute(
        """INSERT INTO behavior_events (user_id,local_client_id,session_hash,event_type,page_key,page_view_id,occurred_at)
           VALUES (?,?,?,?,?,?,?)""",
        (uid, local, "test-session", kind, page, "test-page", stamp(d, hh, mm)),
    )

def record(conn, uid, day, g):
    conn.execute(
        "INSERT INTO weight_records (user_id,record_date,weight_grams,created_at,updated_at) VALUES (?,?,?,?,?)",
        (uid, day.isoformat(), g, stamp(day), stamp(day)),
    )


class AggregationTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.db = Database(Path(self.home.name) / "synthetic.sqlite3", SECRET)

    def tearDown(self):
        self.home.cleanup()

    def overview(self):
        with patch("server.local_today", return_value=TODAY):
            return self.db.admin_overview()

    def test_latest_valid_weight_matching_bmi_and_coverage(self):
        with self.db.connect() as conn:
            for i in range(40):
                uid = new_id(conn, i, height=160 if i < 30 else None)
                if i < 30:
                    record(conn, uid, TODAY-timedelta(days=4), 45000 if i < 10 else 71000)
                    record(conn, uid, TODAY-timedelta(days=3), 65000 if i < 20 else 79500)
                    record(conn, uid, TODAY-timedelta(days=2), 848000)
                    record(conn, uid, TODAY+timedelta(days=1), 89000)
        body = self.overview()["body"]
        self.assertEqual(body["weight"]["coverage"], {"observed": 30, "eligibleAccounts": 40})
        self.assertEqual(body["weight"]["bins"], [{"label": "60–＜70", "count": 20}, {"label": "70–＜80", "count": 10}])
        self.assertEqual(body["height"]["bins"], [{"label": "160–＜170", "count": 30}])
        self.assertEqual(body["bmi"]["bins"], [{"label": "22–＜26", "count": 20}, {"label": "≥30", "count": 10}])
        # These test-only measurements are absent from the returned contract.
        payload = json.dumps(body)
        for token in ("weightGrams","heightCm","userId","displayName","79500","848000"):
            self.assertNotIn(token,payload)

    def test_coverage_hides_small_missing_complement_even_with_many_records(self):
        with self.db.connect() as conn:
            for i in range(24):
                uid = new_id(conn, i, height=None if i < 3 else 160)
                if i >= 3:
                    record(conn, uid, TODAY, 65000)
        self.assertEqual(self.overview()["body"], {x:{"status":"protected"} for x in ("weight","height","bmi")})

    def test_exact_d1_d7_maturity_distinct_days_and_page_scope(self):
        first = TODAY - timedelta(days=8)
        with self.db.connect() as conn:
            for i in range(35):
                uid = new_id(conn, i)
                day = first if i < 30 else TODAY-timedelta(days=6)
                event(conn, uid, day, 0, 3) # UTC previous date; Shanghai calendar matters.
                event(conn, uid, day, 20, 0) # duplicate first day, not two days.
                if i < 12:
                    event(conn, uid, first+timedelta(days=1), 0, 2)
                if 12 <= i < 22:
                    event(conn, uid, first+timedelta(days=7), 23, 59)
                if i >= 22:
                    event(conn, uid, first+timedelta(days=4), 23, 59) # not counted as D7.
                event(conn, uid, TODAY, 0, 1)
                event(conn, uid, first+timedelta(days=7), 12, 0, page="settings")
                event(conn, uid, first+timedelta(days=7), 12, 0, kind="click")
            event(conn, 0, first, local=42)
            event(conn, 999999, first)
        result = self.overview()
        self.assertEqual(result["retention"]["cohortEnd"], first.isoformat())
        self.assertEqual(result["retention"]["day1"], {"status":"ok","returned":12,"eligible":30,"rate":40.0})
        self.assertEqual(result["retention"]["day7"], {"status":"ok","returned":10,"eligible":30,"rate":33.3})
        self.assertEqual(result["frequency"]["sample"], 35)
        self.assertTrue(all(b["count"]>=MIN_GROUP for b in result["frequency"]["bins"]))

    def test_sparse_ordered_and_nominal_buckets_have_safe_complements(self):
        merged = _ordered([1, 15, 5, 24, 2], ["a","b","c","d","e"])
        self.assertEqual(merged["bins"], [{"label":"a 至 b","count":16},{"label":"c 至 e","count":31}])
        modes = _style_distribution([("rose",30),("mint",12),("sky",3)],
                                   [("rose","玫瑰红"),("mint","薄荷绿"),("sky","天空蓝")],"rose")
        self.assertEqual(modes["bins"], [{"label":"玫瑰红","count":30,"kind":"default"},
                                       {"label":"其他／受保护类别","count":15,"kind":"protectedGroup"}])
        self.assertEqual(_style_distribution([("rose",3)],[("rose","玫瑰红")],"rose"),{"status":"protected"})

    def test_retention_small_return_or_small_non_return_is_suppressed(self):
        d = TODAY-timedelta(days=10)
        with self.db.connect() as conn:
            for i in range(24):
                uid = new_id(conn,i)
                event(conn,uid,d)
                if i < 3:
                    event(conn,uid,d+timedelta(days=1))
                if i < 22:
                    event(conn,uid,d+timedelta(days=7))
        r = self.overview()["retention"]
        self.assertEqual(r["day1"],{"status":"protected"})
        self.assertEqual(r["day7"],{"status":"protected"})


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        db = Database(Path(self.home.name) / "synthetic.sqlite3", SECRET)

        class QuietHandler(WeightCalendarHandler):
            database = db
            static_root = Path(self.home.name)
            admin_password = "481502"
            admin_limiter = SlidingRateLimiter(limit=6, window_seconds=900)
            production = True
            allowed_origin = "https://wcal.test"
            def log_message(self, *_):
                pass

        self.db = db
        self.s = ThreadingHTTPServer(("127.0.0.1",0),QuietHandler)
        self.thread = threading.Thread(target=self.s.serve_forever,daemon=True)
        self.thread.start()

    def tearDown(self):
        self.s.shutdown()
        self.s.server_close()
        self.thread.join()
        self.home.cleanup()

    def req(self, method, url, body=None, cookie=None):
        conn = http.client.HTTPConnection(*self.s.server_address, timeout=5)
        headers = {"Origin":"https://wcal.test","Content-Type":"application/json"}
        if cookie:
            headers["Cookie"] = cookie
        conn.request(method,url,json.dumps(body) if body is not None else None,headers)
        r = conn.getresponse()
        out = r.status, dict(r.getheaders()), json.loads(r.read())
        conn.close()
        return out

    def test_new_admin_endpoint_protected_and_login_aggregate_only(self):
        uid = self.db.create_account("312796", "测试用户")
        login = self.req("POST","/api/sessions",{"passcode":"312796"})
        account_cookie=login[1]["Set-Cookie"].split(";")[0]
        for cookie in (None,account_cookie, "wcal_admin=not-a-session"):
            status,headers,body=self.req("GET","/api/admin/overview",cookie=cookie)
            self.assertEqual(status,401)
            self.assertEqual(headers["Cache-Control"],"no-store")
            self.assertNotIn("body",body)
        success, headers, aggregate = self.req("POST","/api/admin/session",{"password":"481502","view":"overview"})
        self.assertEqual(success,200)
        for name in ("HttpOnly","SameSite=Strict","Secure"):
            self.assertIn(name,headers["Set-Cookie"])
        cookie=headers["Set-Cookie"].split(";")[0]
        self.assertEqual(set(aggregate),{"body","styles","frequency","retention","asOf","timeZone","minimumGroup","weightTrends","pageVisits","cloudAdoption","trafficBreakdown","aiAnalytics","passcodeHabits"})
        self.assertNotIn("测试用户",json.dumps(aggregate,ensure_ascii=False))
        self.assertEqual(self.req("GET","/api/admin/overview",cookie=cookie)[2],aggregate)
        self.assertEqual(self.req("GET","/api/admin/overview?slice=one",cookie=cookie)[0],400)
        _,headers,_=self.req("GET","/api/admin/overview",cookie=cookie)
        self.assertEqual(headers["Cache-Control"],"no-store")
        self.assertEqual(self.req("DELETE","/api/admin/session",cookie=cookie)[0],200)
        self.assertEqual(self.req("GET","/api/admin/overview",cookie=cookie)[0],401)

    def test_existing_admin_login_rate_limit_covers_new_login_view(self):
        for i in range(6):
            self.assertEqual(self.req("POST","/api/admin/session",{"password":"000000","view":"overview"})[0],401)
        self.assertEqual(self.req("POST","/api/admin/session",{"password":"481502","view":"overview"})[0],429)
