"""Synthetic account-location tests only. Never query production credentials."""
import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from server import Database, AppError, SlidingRateLimiter, WeightCalendarHandler

SECRET="synthetic-account-lookup-secret-32chars"

class RecoveryLookupTests(unittest.TestCase):
    def setUp(self):
        self.root=tempfile.TemporaryDirectory()
        self.db=Database(Path(self.root.name)/"test.sqlite3",SECRET)
    def tearDown(self): self.root.cleanup()

    def test_exact_identity_and_supplied_tail_only(self):
        account=self.db.create_account("123456","示例甲",phone_last4="0042")
        self.db.create_account("654321","示例乙",phone_last4="0042")
        self.db.create_account("777777","未绑尾号")
        with patch.object(self.db,"_decrypt_passcode",side_effect=AssertionError("must not decrypt")), patch.object(self.db,"_decrypt_phone_last4",side_effect=AssertionError("must not decrypt")):
            expected={"candidates":[{"id":account,"maskedName":"示••"}]}
            self.assertEqual(self.db.admin_recovery_candidates("示例甲","0042"),expected)
            self.assertEqual(self.db.admin_recovery_candidates(f"#{account}","0042"),expected)
            self.assertEqual(self.db.admin_recovery_candidates("示例","0042"),{"candidates":[]})
            self.assertEqual(self.db.admin_recovery_candidates("示例甲","0043"),{"candidates":[]})
            self.assertEqual(self.db.admin_recovery_candidates("未绑尾号","0042"),{"candidates":[]})
            self.assertEqual(self.db.admin_recovery_candidates("示%","0042"),{"candidates":[]})
            for bad_id,bad_tail in [("","0042"),("示例甲","42"),("#x","0042"),("#999999999999999999","0042")]:
                with self.assertRaises(AppError): self.db.admin_recovery_candidates(bad_id,bad_tail)
            self.assertNotIn("0042",json.dumps(expected))
            self.assertNotIn("123456",json.dumps(expected))
    def test_limit_candidate_work(self):
        for i in range(11): self.db.create_account(str(800000+i),"同昵称",phone_last4="0001")
        with patch.object(self.db,"_hash_phone_last4",side_effect=AssertionError("must bound work before verification")):
            with self.assertRaises(AppError): self.db.admin_recovery_candidates("同昵称","0001")

class RecoveryAuthTests(unittest.TestCase):
    def setUp(self):
        self.root=tempfile.TemporaryDirectory()
        self.db=Database(Path(self.root.name)/"test.sqlite3",SECRET)
        self.db.create_account("123456","合成用户",phone_last4="0042")
        db=self.db
        class Handler(WeightCalendarHandler):
            database=db
            static_root=Path(self.root.name)
            admin_password="481502"
            production=True
            allowed_origin="https://wcal.test"
            admin_limiter=SlidingRateLimiter(limit=6,window_seconds=900)
            admin_recovery_limiter=SlidingRateLimiter(limit=6,window_seconds=900)
            admin_recovery_global_limiter=SlidingRateLimiter(limit=24,window_seconds=900)
            def log_message(self,*_): pass
        self.s=ThreadingHTTPServer(("127.0.0.1",0),Handler)
        self.thread=threading.Thread(target=self.s.serve_forever,daemon=True);self.thread.start()
    def tearDown(self):
        self.s.shutdown();self.s.server_close();self.thread.join();self.root.cleanup()
    def req(self,path,body,cookie=None,origin="https://wcal.test"):
        c=http.client.HTTPConnection(*self.s.server_address,timeout=5)
        headers={"Origin":origin,"Content-Type":"application/json"}
        if cookie: headers["Cookie"]=cookie
        c.request("POST",path,json.dumps(body),headers)
        r=c.getresponse();out=r.status,dict(r.getheaders()),json.loads(r.read());c.close();return out
    def test_auth_origin_response_and_rate_limit(self):
        path="/api/admin/recovery-lookup"
        body={"identifier":"合成用户","phoneLast4":"0042"}
        self.assertEqual(self.req(path,body)[0],401)
        user=self.req("/api/sessions",{"passcode":"123456","phoneLast4":"0042"})[1]["Set-Cookie"].split(";")[0]
        self.assertEqual(self.req(path,body,user)[0],401)
        admin=self.req("/api/admin/session",{"password":"481502","view":"overview"})[1]["Set-Cookie"].split(";")[0]
        self.assertGreaterEqual(self.req(path,body,admin,origin="https://other.test")[0],400)
        self.assertEqual(self.req(path+"?q=anything",body,admin)[0],400)
        for i in range(6):
            status,headers,result=self.req(path,body,admin)
            self.assertEqual(status,200)
            self.assertEqual(headers["Cache-Control"],"no-store")
            self.assertEqual(result,{"candidates":[{"id":1,"maskedName":"合••"}]})
        self.assertEqual(self.req(path,body,admin)[0],429)
