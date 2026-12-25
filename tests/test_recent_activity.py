import http.client
import json
import sqlite3
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from server import Database, WeightCalendarHandler, SlidingRateLimiter

SECRET="synthetic-recent-activity-secret-only-20261225"
NOW=datetime(2026,12,25,4,tzinfo=timezone.utc)
DAY="2026-12-24"

class TestRecentActivity(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.time=NOW
        self.clock=patch("server.utc_now",side_effect=lambda:self.time)
        self.calendar=patch("server.local_today",side_effect=lambda:self.time.date())
        self.clock.start();self.calendar.start()
        self.db=Database(Path(self.tmp.name)/"db.sqlite",SECRET)

    def tearDown(self):
        self.calendar.stop();self.clock.stop()
        self.tmp.cleanup()

    def tick(self,days=0):
        self.time+=timedelta(seconds=1,days=days)

    def account(self,code="782061"):
        return self.db.create_account(code,"测试名")

    def activity(self):
        return self.db.admin_recent_activity()["events"]

    def actual(self):
        return [e for e in self.activity() if e["source"]!="record_date"]

    def test_cloud_changed_values_no_duplicate_private_fields_and_clear(self):
        u=self.account()
        self.assertEqual(self.activity(),[])
        self.db.set_initial(u,DAY,65120)
        first=self.actual()[0]
        self.assertEqual(first["recordDate"],DAY)
        self.assertEqual(first["occurredAt"],self.time.isoformat())
        self.assertEqual(first["weightKg"],65.12)
        self.assertEqual(first["source"],"server_action")
        self.tick();self.db.upsert_record(u,DAY,65120)
        self.assertEqual(self.actual()[0],first)
        self.tick();self.db.upsert_record(u,DAY,65080)
        edited=self.actual()[0]
        self.assertEqual(edited["weightKg"],65.08)
        self.assertEqual(edited["subject"],first["subject"])
        self.assertNotEqual(edited["occurredAt"],first["occurredAt"])
        self.tick();self.db.set_health_profile(u,172,22,63000,20)
        goal,weight=self.actual()
        self.assertEqual(goal["kind"],"target_set")
        self.assertEqual(goal["weightKg"],63)
        self.assertNotIn("recordDate",goal)
        self.assertEqual(goal["subject"],weight["subject"])
        self.assertEqual(set(goal),{"id","subject","kind","occurredAt","source","weightKg"})
        self.assertNotIn("测试名",json.dumps(self.activity(),ensure_ascii=False))
        self.tick();self.db.set_health_profile(u,173,21,63000,19)
        self.assertEqual(self.actual()[0],goal)
        self.tick();self.db.set_health_profile(u,173,21,None,None)
        self.assertEqual([e["kind"] for e in self.actual()],["weight_recorded"])
        self.db.delete_record(u,DAY)
        self.assertEqual(self.activity(),[])

    def test_history_only_dates_and_no_old_goals(self):
        u=self.account()
        with self.db.connect() as c:
            # Deliberately put an ambiguous/synthesized last-modified value into
            # an existing data row. Display only the actual recording date.
            c.execute("UPDATE users SET target_weight_grams=?,updated_at=? WHERE id=?",(63000,"2026-12-25T01:02:03+00:00",u))
            c.execute("INSERT INTO weight_records(user_id,record_date,weight_grams,created_at,updated_at) VALUES(?,?,?,?,?)",
                      (u,DAY,67100,"2026-12-25T01:02:03+00:00","2026-12-25T01:02:03+00:00"))
        legacy=self.activity()
        self.assertEqual(len(legacy),1)
        self.assertEqual(legacy[0]["source"],"record_date")
        self.assertIsNone(legacy[0]["occurredAt"])
        self.assertEqual(legacy[0]["recordDate"],DAY)
        self.assertEqual(self.actual(),[])
        self.db.archive_account(u)
        self.assertEqual(self.activity(),[])

    def local(self,records,goal=None):
        return self.db.upsert_local_client("local-activity-fixture-1234",{
            "account":{"userId":"local-activity-fixture-1234","displayName":"测试名","targetWeightGrams":goal},
            "records":[{"date":day,"weightGrams":grams,"updatedAt":"2026-01-01T00:00:00+00:00"} for day,grams in records]
        })

    def test_local_first_snapshot_skipped_updates_and_deletes_only(self):
        # The bare client registry may exist before the first data snapshot.
        self.db.ensure_local_client("local-activity-fixture-1234")
        self.local([(DAY,63000)],62000)
        self.assertEqual(self.actual(),[])
        self.assertEqual(self.activity()[0]["source"],"record_date")
        self.tick();self.local([(DAY,63000)],62000)
        self.assertEqual(self.actual(),[])
        self.tick();self.local([(DAY,63200)],61500)
        actual=self.actual()
        self.assertEqual({e["kind"] for e in actual},{"weight_recorded","target_set"})
        self.assertTrue(all(e["source"]=="sync_observed" and e["occurredAt"]==self.time.isoformat() for e in actual))
        self.assertEqual(len({e["subject"] for e in actual}),1)
        self.tick();self.local([],None)
        self.assertEqual(self.activity(),[])
        with self.db.connect() as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM recent_activity").fetchone()[0],0)

    def test_merge_does_not_invent_events_and_removes_old_slot(self):
        u=self.account(); self.db.set_initial(u,DAY,65100)
        self.db.set_health_profile(u,170,20,64000,19)
        self.assertEqual(len(self.actual()),2)
        self.db.merge_client_data(u,{"account":{"targetWeightGrams":63000},"records":[{"date":DAY,"weightGrams":66000}]})
        self.assertEqual(self.actual(),[])
        self.assertEqual(self.activity()[0]["source"],"record_date")

    def test_retention_cap_and_archive(self):
        with patch("server.RECENT_ACTIVITY_STORAGE_LIMIT",4):
            for i in range(8):
                u=self.account(f"7820{i:02}")
                self.tick(); self.db.set_initial(u,DAY,62000+i)
            with self.db.connect() as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM recent_activity").fetchone()[0],4)
            self.assertEqual(len(self.actual()),4)
            self.assertEqual(len(self.activity()),8) # recent retained dates, no duplicate slots
            self.tick(days=31); self.db.purge_recent_activity()
            self.assertEqual(self.activity(),[])
            with self.db.connect() as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM recent_activity").fetchone()[0],0)

    def test_limit_order_identity_and_idempotent_schema(self):
        first_user=self.account("700010")
        for i in range(35):
            self.tick()
            uid=first_user if i==0 else self.account(f"700{i+100:03}")
            self.db.set_initial(uid,DAY,65000+i)
        result=self.db.admin_recent_activity()
        self.assertEqual(len(result["events"]),30)
        self.assertTrue(all(e["source"]=="server_action" for e in result["events"]))
        self.assertEqual(result["events"],sorted(result["events"],key=lambda e:e["occurredAt"],reverse=True))
        self.assertEqual(len({e["subject"] for e in result["events"]}),30)
        reopened=Database(self.db.path,SECRET)
        self.assertEqual(reopened.admin_recent_activity(),result)
        with reopened.connect() as c:
            self.assertEqual(c.execute("PRAGMA foreign_key_check").fetchall(),[])
        # Archive accounts with actual live activity. No event/weight leaks.
        reopened.archive_account(uid)
        self.assertNotIn(result["events"][0]["subject"],{e["subject"] for e in reopened.admin_recent_activity()["events"]})

    def test_endpoint_admin_only_cache_query_and_logout(self):
        u=self.account();self.db.set_initial(u,DAY,65100)
        db=self.db
        class Quiet(WeightCalendarHandler):
            database=db
            static_root=Path(self.tmp.name)
            admin_password="482981"
            admin_limiter=SlidingRateLimiter(limit=6,window_seconds=900)
            production=True
            allowed_origin="https://wcal.test"
            def log_message(self,*_):pass
        http=ThreadingHTTPServer(("127.0.0.1",0),Quiet)
        t=threading.Thread(target=http.serve_forever,daemon=True);t.start()
        def req(method,path,body=None,cookie=None):
            conn=http_client.HTTPConnection(*http.server_address,timeout=5)
            headers={"Origin":"https://wcal.test","Content-Type":"application/json"}
            if cookie:headers["Cookie"]=cookie
            conn.request(method,path,json.dumps(body) if body is not None else None,headers)
            r=conn.getresponse();result=r.status,dict(r.getheaders()),json.loads(r.read());conn.close()
            return result
        import http.client as http_client
        try:
            url="/api/admin/recent-activity"
            user=self.db.create_session(u)
            for cookie in (None,"wcal_session="+user,"wcal_admin=invalid"):
                status,headers,body=req("GET",url,cookie=cookie)
                self.assertEqual(status,401);self.assertEqual(headers["Cache-Control"],"no-store")
                self.assertNotIn("events",body)
            status,headers,overview=req("POST","/api/admin/session",{"password":"482981","view":"overview"})
            self.assertEqual(status,200);self.assertNotIn("events",overview)
            cookie=headers["Set-Cookie"].split(";")[0]
            status,headers,activity=req("GET",url,cookie=cookie)
            self.assertEqual(status,200);self.assertEqual(headers["Cache-Control"],"no-store")
            self.assertEqual(activity,self.db.admin_recent_activity())
            self.assertEqual(req("GET",url+"?user=1",cookie=cookie)[0],400)
            self.assertEqual(req("DELETE","/api/admin/session",cookie=cookie)[0],200)
            self.assertEqual(req("GET",url,cookie=cookie)[0],401)
        finally:
            http.shutdown();http.server_close();t.join()
