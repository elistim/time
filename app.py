import json
import production
import secrets
import hashlib
from datetime import date
import os
import threading
from functools import wraps
from typing import Literal

lock = threading.RLock()


def serialized(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        with lock:
            return fn(*args, **kwargs)
    return wrapped

import re
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


BASE_DIR = Path(__file__).parent
DATA_FILE = BASE_DIR / "data.json"
USERS_DIR = BASE_DIR / "data"
LOCAL_TZ = timezone(timedelta(hours=int(os.getenv("WORK_UTC_OFFSET", "7"))), name="Local")
USER_RE = re.compile(r"[^A-Za-z0-9_.-]+")

app = FastAPI()


class StartRequest(BaseModel):
    note: Optional[str] = ""


class SessionUpdateRequest(BaseModel):
    start: str
    end: Optional[str] = None
    note: Optional[str] = ""


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def user_file(username: Optional[str]) -> Path:
    if not username:
        return DATA_FILE

    safe_name = USER_RE.sub("_", username.strip()).strip("._-")
    if not safe_name:
        raise HTTPException(status_code=400, detail="Invalid username")

    USERS_DIR.mkdir(exist_ok=True)
    return USERS_DIR / f"{safe_name}.json"


def load_data(username: Optional[str] = None) -> dict:
    data_file = user_file(username)
    if not data_file.exists():
        return {"sessions": []}

    data = json.loads(data_file.read_text(encoding="utf-8"))
    data.setdefault("sessions", [])
    return data


def save_data(data: dict, username: Optional[str] = None) -> None:
    target = user_file(username)
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(target)


def active_session(data: dict) -> Optional[dict]:
    return next((session for session in data["sessions"] if not session.get("end")), None)


def seconds_between(start: str, end: Optional[str] = None) -> int:
    start_dt = parse_dt(start)
    end_dt = parse_dt(end) if end else now_utc()
    return max(0, int((end_dt - start_dt).total_seconds()))


def local_date(value: str) -> str:
    return parse_dt(value).astimezone(LOCAL_TZ).date().isoformat()


def summarize(data: dict) -> dict:
    now = now_utc()
    today = now.astimezone(LOCAL_TZ).date()
    week_start = today.fromordinal(today.toordinal() - today.weekday())
    month_start = today.replace(day=1)

    totals = {"today": 0, "week": 0, "month": 0, "all": 0}
    by_day = {}
    sessions = []

    for index, session in enumerate(data["sessions"]):
        duration = seconds_between(session["start"], session.get("end"))
        started = parse_dt(session["start"]).astimezone(LOCAL_TZ)
        date_key = started.date().isoformat()
        entry = {
            "id": index,
            "start": session["start"],
            "end": session.get("end"),
            "note": session.get("note", ""),
            "duration": duration,
            "date": date_key,
        }
        sessions.append(entry)

    # Split shifts at local midnight; merge overlapping intervals.
    intervals = {}
    for s in data["sessions"]:
        start = parse_dt(s["start"]).astimezone(LOCAL_TZ)
        end = parse_dt(s["end"]).astimezone(LOCAL_TZ) if s.get("end") else now.astimezone(LOCAL_TZ)
        while start < end:
            limit = min(end, (start + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0))
            intervals.setdefault(start.date(), []).append((start, limit, s.get("source") == "wifi"))
            start = limit
    by_day = {}
    breaks = {}
    totals = dict.fromkeys(totals, 0)
    for day, spans in intervals.items():
        key = day.isoformat()
        merged = []
        for a,b,_ in sorted(spans):
            if merged and a <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a,b])
        gross = int(sum((b-a).total_seconds() for a,b in merged))
        gap = int((merged[-1][1]-merged[0][0]).total_seconds()) - gross
        auto = any(w for _,_,w in spans)
        noon = merged[0][0].replace(hour=12, minute=0, second=0, microsecond=0)
        lunch_end = noon + timedelta(hours=1)
        deduction = int(sum(
            max(0, (min(b, lunch_end) - max(a, noon)).total_seconds())
            for a, b in merged
        )) if auto else 0
        override = data.get("breaks",{}).get(key)
        if override is not None:
            deduction = min(gross, override*60)
        breaks[key] = {"seconds":deduction,"gap":gap,"gross":gross,"override":override,"auto":auto}
        if day == today:
            breaks[key]["until_noon"] = int((noon - now).total_seconds())
        net = gross-deduction
        by_day[key] = net
        totals["all"] += net
        if day == today:
            totals["today"] += net
        if week_start <= day <= today:
            totals["week"] += net
        if month_start <= day <= today:
            totals["month"] += net
    active = active_session(data)
    return {
        "breaks": breaks,
        "vacations": data.get("vacations", []),
        "today": today.isoformat(),
        "paired": bool(data.get("device_hash")),
        "running": active is not None,
        "active": active,
        "totals": totals,
        "by_day": by_day,
        "sessions": list(reversed(sessions)),
        "timezone": str(LOCAL_TZ),
    }


@app.get("/api/data")
def get_data(x_remote_user: Optional[str] = Header(None)):
    return summarize(load_data(x_remote_user))


@app.get("/", response_class=HTMLResponse)
def index(x_remote_user: Optional[str] = Header(None)):
    html = (BASE_DIR / "static" / "index.html").read_text(encoding="utf-8")
    initial_state = json.dumps(summarize(load_data(x_remote_user)), ensure_ascii=False).replace("<", chr(92) + "u003c")
    return html.replace(
        '<script src="/assets/app.js?v=16"></script>',
        f'<script>window.__INITIAL_STATE__ = {initial_state};</script>\n    <script src="/assets/app.js?v=16"></script>',
    )


@app.post("/api/start")
@serialized
def start_work(req: StartRequest, x_remote_user: Optional[str] = Header(None)):
    data = load_data(x_remote_user)
    if active_session(data):
        raise HTTPException(status_code=409, detail="Work timer is already running")

    data["sessions"].append({
        "start": iso(now_utc()),
        "end": None,
        "note": (req.note or "").strip(),
    })
    save_data(data, x_remote_user)
    return summarize(data)


@app.post("/api/stop")
@serialized
def stop_work(x_remote_user: Optional[str] = Header(None)):
    data = load_data(x_remote_user)
    session = active_session(data)
    if not session:
        raise HTTPException(status_code=409, detail="Work timer is not running")

    session["end"] = iso(now_utc())
    save_data(data, x_remote_user)
    return summarize(data)


@app.put("/api/session/{session_id}")
@serialized
def update_session(session_id: int, req: SessionUpdateRequest, x_remote_user: Optional[str] = Header(None)):
    data = load_data(x_remote_user)
    if session_id < 0 or session_id >= len(data["sessions"]):
        raise HTTPException(status_code=404, detail="Session not found")

    start_dt = parse_dt(req.start)
    end_dt = parse_dt(req.end) if req.end else None
    if end_dt and end_dt <= start_dt:
        raise HTTPException(status_code=400, detail="End time must be after start time")

    if end_dt is None:
        another_active = any(
            index != session_id and not session.get("end")
            for index, session in enumerate(data["sessions"])
        )
        if another_active:
            raise HTTPException(status_code=409, detail="Another session is already running")

    session = data["sessions"][session_id]
    session.pop("wifi_left", None)
    session["start"] = iso(start_dt)
    session["end"] = iso(end_dt) if end_dt else None
    session["note"] = (req.note or "").strip()
    save_data(data, x_remote_user)
    return summarize(data)


@app.delete("/api/session/{session_id}")
def delete_session(session_id: int, x_remote_user: Optional[str] = Header(None)):
    return remove_session(session_id, x_remote_user)


@app.post("/api/session/{session_id}/delete")
def delete_session_post(session_id: int, x_remote_user: Optional[str] = Header(None)):
    return remove_session(session_id, x_remote_user)


@serialized
def remove_session(session_id: int, x_remote_user: Optional[str] = None):
    data = load_data(x_remote_user)
    if session_id < 0 or session_id >= len(data["sessions"]):
        raise HTTPException(status_code=404, detail="Session not found")

    data["sessions"].pop(session_id)
    save_data(data, x_remote_user)
    return summarize(data)


@app.get("/api/calendar/{year}")
def calendar_data(year: int):
    if not 2000 <= year <= now_utc().year + 1:
        raise HTTPException(404, "No calendar")
    return production.get_year(year)


class VacationRequest(BaseModel):
    start: date
    end: date
    remove: bool = False


@app.put("/api/vacation")
@serialized
def set_vacation(req: VacationRequest, x_remote_user: Optional[str] = Header(None)):
    if req.end < req.start:
        raise HTTPException(422, "Дата окончания раньше начала отпуска")
    data = load_data(x_remote_user)
    periods = data.setdefault("vacations", [])
    period = {"start": req.start.isoformat(), "end": req.end.isoformat()}
    if req.remove:
        if period in periods:
            periods.remove(period)
    elif period not in periods:
        if any(item["start"] <= period["end"] and item["end"] >= period["start"]
               for item in periods):
            raise HTTPException(409, "Эти даты пересекаются с другим отпуском")
        periods.append(period)
        periods.sort(key=lambda item: item["start"])
    save_data(data, x_remote_user)
    return summarize(data)


class BreakRequest(BaseModel):
    day: date
    minutes: Optional[int] = None


@app.put("/api/break")
@serialized
def set_break(req: BreakRequest, x_remote_user: Optional[str] = Header(None)):
    data = load_data(x_remote_user)
    key = req.day.isoformat()
    if req.minutes is not None and not 0 <= req.minutes <= 1440:
        raise HTTPException(422, "Invalid break")
    breaks = data.setdefault("breaks", {})
    if req.minutes is None:
        breaks.pop(key, None)
    else:
        breaks[key] = req.minutes
    save_data(data, x_remote_user)
    return summarize(data)


@app.post("/api/device")
@serialized
def pair(x_remote_user: Optional[str] = Header(None), x_pair: Optional[str] = Header(None)):
    if not x_remote_user or x_pair not in ("create","revoke"):
        raise HTTPException(403, "Sign in first")
    data = load_data(x_remote_user)
    token = secrets.token_urlsafe(32) if x_pair == "create" else ""
    data["device_hash"] = hashlib.sha256(token.encode()).hexdigest() if token else ""
    save_data(data, x_remote_user)
    return {"token": token, "user": x_remote_user}


class WifiEvent(BaseModel):
    event: Literal["arrive", "leave", "status"]
    at: int  # Unix seconds from Android
    delayed: bool = False


@app.post("/api/wifi")
@serialized
def wifi(req: WifiEvent, x_device: str = Header(""), x_device_user: str = Header("")):
    x_remote_user = x_device_user
    if not x_remote_user:
        raise HTTPException(401, "Authenticated user required")
    now = int(now_utc().timestamp())
    if not now - 86400 <= req.at <= now + 60:
        raise HTTPException(422, "Check phone clock")
    data = load_data(x_remote_user)
    if not x_device or not secrets.compare_digest(data.get("device_hash", ""), hashlib.sha256(x_device.encode()).hexdigest()):
        raise HTTPException(403, "Invalid device")
    def device_response(result):
        current = active_session(data)
        auto = bool(current and current.get("source") == "wifi")
        return {"result": result, "today_seconds": summarize(data)["totals"]["today"],
                "wifi_running": auto, "manual": bool(current and not auto)}

    if req.event == "status":
        return device_response("status")
    if req.at <= data.get("wifi_at", 0):
        return device_response("duplicate")
    data["wifi_at"] = req.at
    stamp = datetime.fromtimestamp(req.at, timezone.utc)
    active = active_session(data)
    last = data["sessions"][-1] if data["sessions"] else None
    result = "unchanged"
    if req.event == "arrive" and not active:
        gap = (stamp - parse_dt(last["end"])).total_seconds() if last else None
        if not req.delayed and last and last.get("wifi_left") and 0 <= gap <= 300:
            last["end"] = None
            last.pop("wifi_left")
            result = "resumed"
        elif all(parse_dt(s["end"]) <= stamp for s in data["sessions"]):
            data["sessions"].append({"start": iso(stamp), "end": None,
                                      "source": "wifi", "note": "Офис · Wi-Fi"})
            result = "started"
    elif req.event == "leave" and active and active.get("source") == "wifi":
        if stamp > parse_dt(active["start"]):
            active.update(end=iso(stamp), wifi_left=True)
            result = "stopped"
    save_data(data, x_remote_user)
    return device_response(result)


app.mount("/", StaticFiles(directory=BASE_DIR / "static", html=True), name="static")
