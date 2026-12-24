"""Synthetic source-state and access aggregation/regression checks."""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from server import Database, SHANGHAI
from wcal_overview import _cloud_adoption,_traffic_breakdown,_protected_access_groups
from test_overview import SECRET,new_id,event
from test_page_visit_overview import visit

END=datetime(2026,12,18,0,tzinfo=SHANGHAI)
TODAY=END.date()
START=TODAY-timedelta(days=28)

class AdoptionAndAccessTests(unittest.TestCase):
    def setUp(self):
        self.home=tempfile.TemporaryDirectory()
        self.db=Database(Path(self.home.name)/"synthetic.sqlite3",SECRET)
    def tearDown(self):
        self.home.cleanup()

    def test_cloud_ratio_dedup_link_missing_and_matched_scope(self):
        with self.db.connect() as c:
            for i in range(22):
                uid=new_id(c,i)
                if i < 15:
                    event(c,uid,START,0,0)
                    event(c,uid,START,9,0)
                else:
                    event(c,uid,TODAY,0,0)         # incomplete today.
                    event(c,uid,START,9,0,page="cloud-sync") # not a calendar opening.
            for i in range(14):
                name=f"synthetic-local-{i}"
                local_id=c.execute("INSERT INTO local_clients(client_uid,created_at,updated_at) VALUES (?,'','')",(name,)).lastrowid
                event(c,0,START,0,2,local=local_id)
                event(c,0,START,0,4,local=local_id)
                if i==0:
                    c.execute("INSERT INTO local_client_links(client_uid,user_id,linked_at) VALUES (?,1,'')",(name,))
            event(c,0,START,3)
            event(c,999,START,3)
            agg=_cloud_adoption(c,START,TODAY,SHANGHAI)
            self.assertEqual(agg,dict(status="ok",cloud=15,known=28,rate=53.6))
            c.execute("DELETE FROM local_clients WHERE id > 3")
            self.assertEqual(_cloud_adoption(c,START,TODAY,SHANGHAI),{"status":"protected"})

    def test_device_and_region_are_pv_with_distinct_gate_and_no_raw(self):
        with self.db.connect() as c:
            def hits(start,n,ua,cc,r,count=1,when=END-timedelta(seconds=1)):
                for i in range(start,start+n):
                    for j in range(count):
                        visit(c,i,when)
                        c.execute(
                            """UPDATE access_events SET country_code=?,region=?,city='synthetic city',user_agent=?
                               WHERE id = last_insert_rowid()""",(cc,r,ua),
                        )
            hits(0,12,"Mozilla iPhone model-not-known","CN","四川省",2)
            hits(30,11,"Mozilla Android Mobile MODEL-NOT-RELEASED","CN","Guangdong Province")
            hits(50,13,"Safari on Macintosh","GB","some county")
            hits(70,1,"Android tablet secret","ZZ","secret hidden city",25)
            hits(90,1,"Mozilla Windows Phone Android Mobile","CN","newly invented region")
            hits(110,20,"Mozilla iPhone","ZZ","unknown",when=END) # outside complete days.
            data=_traffic_breakdown(c,START,TODAY,SHANGHAI)
        self.assertEqual(data["phones"],dict(status="ok",sample=74,bins=[dict(key="__unknown__",count=39),dict(key="iphone",count=24),dict(key="android",count=11)]))
        self.assertEqual(data["country"],dict(status="ok",sample=74,bins=[dict(key="CN",count=36),dict(key="__protected__",count=38)]))
        self.assertEqual(data["province"],dict(status="ok",sample=36,bins=[dict(key="四川",count=24),dict(key="__protected__",count=12)]))
        payload=json.dumps(data,ensure_ascii=False)
        for token in ("192.0.2.111","MODEL-NOT-RELEASED","synthetic city","hidden city","newly invented region","localId","visitorHash","Sichuan"):
            self.assertNotIn(token,payload)

    def test_single_visitor_cannot_make_repeat_bucket_visible(self):
        self.assertEqual(_protected_access_groups([("small",340,1)]),{"status":"protected"})
        self.assertEqual(_protected_access_groups([("tiny",50,3),("stable",22,11)]),
                         dict(status="ok",sample=72,bins=[dict(key="__protected__",count=72)]))
