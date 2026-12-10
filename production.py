import calendar
import json
import re
import threading
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).parent
CACHE = ROOT / "data" / "calendar-cache"
BUILTIN = ROOT / "calendars"
gate = threading.Lock()
retry = {}


def validate(raw, year):
    obj = json.loads(raw)
    if obj["year"] != year or len(obj["months"]) != 12:
        raise ValueError("wrong calendar")
    days = {}
    for month, entry in enumerate(obj["months"], 1):
        if entry["month"] != month:
            raise ValueError("wrong month")
        length = calendar.monthrange(year, month)[1]
        hours = dict.fromkeys(range(1, length+1), 8)
        seen = set()
        for token in entry["days"].split(","):
            if not re.fullmatch(r"[0-9]{1,2}[*+]?", token):
                raise ValueError("unknown marker")
            day = int(token.rstrip("*+"))
            if day not in hours or day in seen:
                raise ValueError("invalid day")
            seen.add(day)
            hours[day] = 7 if token.endswith("*") else 0
        if not 5 <= len(seen) <= 22:
            raise ValueError("incomplete month")
        days.update({f"{year}-{month:02}-{d:02}": h for d,h in hours.items()})
    stats = obj["statistic"]
    if sum(days.values()) != stats["hours40"] or sum(bool(x) for x in days.values()) != stats["workdays"]:
        raise ValueError("totals mismatch")
    return days


def get_year(year):
    target = CACHE / f"{year}.json"
    with gate:
        now = time.time()
        cached = None
        for path in (target, BUILTIN / target.name):
            try:
                cached = validate(path.read_bytes(), year)
                if path == target and 0 <= now-path.stat().st_mtime < 86400:
                    return dict(days=cached, source="cache")
                break
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                continue
        if now >= retry.get(year, 0):
            retry[year] = now + 1800
            try:
                with urlopen(f"https://xmlcalendar.ru/data/ru/{year}/calendar.json", timeout=4) as response:
                    if not response.geturl().startswith("https://xmlcalendar.ru/"):
                        raise ValueError("unexpected host")
                    raw = response.read(65536)
                days = validate(raw, year)
                CACHE.mkdir(parents=True, exist_ok=True)
                tmp = target.with_suffix(".tmp")
                tmp.write_bytes(raw)
                tmp.replace(target)
                return dict(days=days, source="network")
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass
        return dict(days=cached or {}, source="fallback" if cached else "missing")
