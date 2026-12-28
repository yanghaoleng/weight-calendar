"""Only synthetic credentials are used. No production access."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from server import Database, DuplicatePasscode, Unauthorized, InvalidCredentials, AppError, date_compatible_passcode
from wcal_overview import _passcode_habits

class PasswordHabitsTests(unittest.TestCase):
    def setUp(self):
        self.home=TemporaryDirectory()
        self.db=Database(Path(self.home.name)/"test.sqlite3","synthetic-habits-test-secret-32chars")
    def tearDown(self):
        self.home.cleanup()
    def raw(self):
        with self.db.connect() as c:
            return tuple(c.execute("SELECT length4,length6,date_compatible,non_date FROM passcode_habits").fetchone())
    def overview(self):
        with self.db.connect() as c: return _passcode_habits(c)
    def test_real_calendar_compatibility(self):
        for code in ["0229","9912","200002","991231","000229","202602","1231"]:
            self.assertTrue(date_compatible_passcode(code),code)
        for code in ["0230","1299","0000","200013","010229","20260299","991332","20260431","19000229"]:
            self.assertFalse(date_compatible_passcode(code),code)
    def test_success_only_duplicate_invalid_login_and_same_unchanged(self):
        self.assertEqual(self.overview()["length"]["status"],"no_data")
        uid=self.db.create_account("0229")
        self.assertEqual(self.raw(),(1,0,1,0))
        self.assertEqual(self.db.authenticate("0229"),uid)
        self.db.passcode_available("9999")
        with self.assertRaises(InvalidCredentials): self.db.authenticate("9999")
        with self.assertRaises(DuplicatePasscode): self.db.create_account("0229")
        with self.assertRaises(AppError): self.db.create_account("12")
        with self.assertRaises(Unauthorized): self.db.change_passcode(9999,"991332")
        self.db.change_passcode(uid,"0229")
        self.assertEqual(self.raw(),(1,0,1,0))
        uid2=self.db.create_account("991332")
        with self.assertRaises(DuplicatePasscode): self.db.change_passcode(uid,"991332")
        self.assertEqual(self.raw(),(1,1,1,1))
        self.db.change_passcode(uid,"9999")
        self.assertEqual(self.raw(),(2,1,1,2))
        self.assertEqual(self.db.authenticate("9999"),uid)
        self.assertEqual(self.overview()["length"],{"status":"protected"})
        self.assertEqual(self.overview()["dateShape"],{"status":"protected"})
    def test_concurrent_atomic_and_separate_margins(self):
        # Ten unique synthetic credentials. Each marginal bin has >= five.
        codes=["9901","9902","9903","9904","9905","999999","999998","999997","999996","999995"]
        with ThreadPoolExecutor(max_workers=5) as pool:
            ids=list(pool.map(self.db.create_account,codes))
        self.assertEqual(len(set(ids)),10)
        self.assertEqual(self.raw(),(5,5,5,5))
        o=self.overview()
        self.assertEqual(o["length"]["bins"],[{"label":"4 位","count":5},{"label":"6 位","count":5}])
        self.assertEqual(o["dateShape"]["bins"],[{"label":"日期类","count":5},{"label":"非日期类","count":5}])
        with self.db.connect() as c:
            self.assertEqual([r[1] for r in c.execute("PRAGMA table_info(passcode_habits)")],
                             ["id","started_day","length4","length6","date_compatible","non_date"])
    def test_existing_length_metadata_only_and_small_residual_protected(self):
        # Synthetic fixed-size envelope shapes, no credential material read.
        with self.db.connect() as c:
            for i in range(12):
                c.execute("""INSERT INTO users(passcode_lookup,passcode_salt,passcode_hash,
                    passcode_ciphertext,created_at,updated_at) VALUES(?,?,?,?,?,?)""",
                    (f"shape-{i}","fake","fake","X"*(72 if i<7 else 76),"2026-12-01","2026-12-01"))
            o=_passcode_habits(c)
            self.assertEqual(o["currentLength"]["bins"],[{"label":"4 位","count":7},{"label":"6 位","count":5}])
            self.assertEqual(o["currentLength"]["coverage"],{"known":12,"total":12})
            self.assertEqual(o["dateShape"]["status"],"no_data")
            c.execute("""INSERT INTO users(passcode_lookup,passcode_salt,passcode_hash,passcode_ciphertext,
                    created_at,updated_at) VALUES('unknown','fake','fake','X','2026-12-01','2026-12-01')""")
            self.assertEqual(_passcode_habits(c)["currentLength"],{"status":"protected"})
    def test_no_backfill_existing_accounts_on_restart(self):
        with self.db.connect() as c:
            c.execute("""INSERT INTO users(passcode_lookup,passcode_salt,passcode_hash,passcode_ciphertext,created_at,updated_at)
                         VALUES('synthetic','demo','demo','fixture-ciphertext','2026-12-01','2026-12-01')""")
        # Reinitialize the same DB: no password statistics are replayed.
        self.db=Database(self.db.path,"synthetic-habits-test-secret-32chars")
        self.assertEqual(self.raw(),(0,0,0,0))
