import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path
import tempfile
from unittest.mock import patch
import app
import production

class WorkTest(unittest.TestCase):
    def test_years(self):
        for year in (2025,2026,2027):
            days=production.validate((production.BUILTIN/f"{year}.json").read_bytes(),year)
            self.assertEqual(sum(days.values()),1972)
        self.assertEqual(days["2027-02-20"],7)
        self.assertEqual(days["2027-02-22"],0)

    def test_break(self):
        s=lambda a,b:dict(start=f"2026-12-10T{a}:00+07:00",end=f"2026-12-10T{b}:00+07:00",source="wifi")
        for spans in [[s("09:00","18:00")],[s("09:00","12:00"),s("13:00","18:00")]]:
            self.assertEqual(app.summarize(dict(sessions=spans))["totals"]["all"],28800)
        self.assertEqual(app.summarize(dict(sessions=[s("09:00","17:00")]))["totals"]["all"],25200)

        for spans, minutes in [
            ([s("07:00","12:00")], 300),
            ([s("12:00","12:30")], 0),
            ([s("12:30","14:00")], 60),
            ([s("09:00","12:15"),s("12:45","18:00")], 480),
            ([s("09:00","13:00"),s("14:00","18:00")], 420),
        ]:
            self.assertEqual(app.summarize(dict(sessions=spans))["totals"]["all"], minutes*60)

    def test_phone(self):
        now=datetime(2026,12,10,12,tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as folder,patch.object(app,"USERS_DIR",Path(folder)),patch.object(app,"now_utc",return_value=now):
            token=app.pair("test","create")["token"]
            def event(name,seconds):
                return app.wifi(app.WifiEvent(event=name,at=int(now.timestamp())+seconds),token,"test")["result"]
            self.assertEqual(event("arrive",-600),"started")
            self.assertEqual(event("arrive",-600),"duplicate")
            self.assertEqual(event("leave",-360),"stopped")
            self.assertEqual(event("arrive",-120),"resumed")
            self.assertEqual(event("leave",-1),"stopped")
            app.pair("test","revoke")
            with self.assertRaises(app.HTTPException):
                event("arrive",0)

    def test_vacation(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(app,"USERS_DIR",Path(folder)):
            req=app.VacationRequest(start="2026-12-28", end="2027-01-12")
            self.assertEqual(len(app.set_vacation(req,"a")["vacations"]),1)
            self.assertEqual(len(app.set_vacation(req,"a")["vacations"]),1)
            self.assertFalse(app.get_data("b")["vacations"])
            with self.assertRaises(app.HTTPException):
                app.set_vacation(app.VacationRequest(start="2027-01-12",end="2027-01-14"),"a")
            req.remove=True
            self.assertFalse(app.set_vacation(req,"a")["vacations"])

    def test_phone_status(self):
        now=datetime(2026,12,10,10,tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as folder,patch.object(app,"USERS_DIR",Path(folder)),patch.object(app,"now_utc",return_value=now):
            token=app.pair("test","create")["token"]
            def event(name,seconds):
                return app.wifi(app.WifiEvent(event=name,at=int(now.timestamp())+seconds,delayed=True),token,"test")
            self.assertFalse(event("status",0)["wifi_running"])
            self.assertTrue(event("arrive",-18000)["wifi_running"])
            self.assertEqual(event("status",0)["today_seconds"],14400)
            self.assertEqual(event("leave",-120)["result"],"stopped")
            self.assertEqual(event("arrive",-60)["result"],"started")
            self.assertEqual(len(app.load_data("test")["sessions"]),2)
            self.assertFalse(event("status",0)["manual"])
