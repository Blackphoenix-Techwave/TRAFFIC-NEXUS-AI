"""Calendar module: which days are Thai holidays, and which days are special for traffic. Stdlib only.

Why: until now a 'holiday' was only Saturday/Sunday, so a Wednesday public holiday was treated as a normal working day by the hour prior, the OTP statistics,
the ledger buckets and the AI. Traffic on a public holiday, and on the eve of / return from a long weekend, is very different.

Two sources, kept apart so the basis of every answer can be told:
  * rule      fixed-date holidays by law/tradition (1 Jan, Chakri 6 Apr, Songkran 13-15 Apr, ...) and their weekend substitution (the next working day that is
              not itself a holiday). Computed here: they do not change from year to year.
  * announced lunar holidays (Makha, Visakha, Asalha ...), Cabinet special holidays, announced substitutes and big events. They differ every year and cannot be
              computed, so they live in data/calendar/th-extra.json, one hand-maintained list per year with a source for each row.
A year with no entry in that file is reported as partial (`coverage`): lunar holidays and special days are then unknown and the answer says so instead of guessing.
It does not know private-sector or school calendars: 'holiday' means government holiday or weekend.
"""
from __future__ import annotations

import functools
import json
import os
import time
from datetime import date, datetime, timedelta, timezone

TH = timezone(timedelta(hours=7))
EXTRA_FILE = os.environ.get("TN_CALENDAR_FILE") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "calendar", "th-extra.json")

# (month, day, name_th): government/bank holidays fixed by date. Labour Day (1 May) is a bank/private-sector holiday and is kept because it empties the roads too.
FIXED = ((1, 1, "วันขึ้นปีใหม่"), (4, 6, "วันจักรี"), (4, 13, "วันสงกรานต์"), (4, 14, "วันสงกรานต์"), (4, 15, "วันสงกรานต์"), (5, 1, "วันแรงงานแห่งชาติ"),
         (5, 4, "วันฉัตรมงคล"), (6, 3, "วันเฉลิมพระชนมพรรษา สมเด็จพระราชินี"), (7, 28, "วันเฉลิมพระชนมพรรษา พระบาทสมเด็จพระเจ้าอยู่หัว"), (8, 12, "วันแม่แห่งชาติ"),
         (10, 13, "วันนวมินทรมหาราช"), (10, 23, "วันปิยมหาราช"), (12, 5, "วันพ่อแห่งชาติ"), (12, 10, "วันรัฐธรรมนูญ"), (12, 31, "วันสิ้นปี"))
LONG_RUN = 3                                  # consecutive days off that count as a 'long weekend'
_cache = {"mtime": None, "years": {}}


def _extra() -> dict:
    """year (int) -> list of rows from the extra file; re-read when the file changes, {} when absent or broken (the answer then says 'partial')."""
    try:
        m = os.path.getmtime(EXTRA_FILE)
    except OSError:
        return {}
    if _cache["mtime"] != m:
        try:
            with open(EXTRA_FILE, encoding="utf8") as f:
                raw = json.load(f).get("years", {})
            years = {int(y): [r for r in rows if isinstance(r, dict) and r.get("date")] for y, rows in raw.items()}
        except (OSError, ValueError, AttributeError):
            years = {}
        _cache.update(mtime=m, years=years)
    return _cache["years"]


def _d(s):
    try:
        return date.fromisoformat(str(s))
    except ValueError:
        return None


def _is_weekend(d: date) -> bool:
    return d.weekday() >= 5


def _year_holidays(year: int) -> dict:
    _extra()                                                              # refresh the file cache first so the key below reflects the current file
    return _year_cached(year, _cache["mtime"])


@functools.lru_cache(maxsize=16)
def _year_cached(year: int, _mtime) -> dict:
    """date -> {name_th, basis, source?} for holidays that START in `year` (a substitute may land in the next year). Cached per (year, file version)."""
    hol = {}
    for r in _extra().get(year, []):
        d = _d(r["date"])
        if d and r.get("kind") == "holiday":
            hol[d] = {"name_th": r.get("name_th", "วันหยุด"), "basis": "announced", "source": r.get("source")}
    fixed = [(date(year, m, dd), name) for m, dd, name in FIXED]
    for d, name in fixed:
        hol.setdefault(d, {"name_th": name, "basis": "rule"})
    for d, name in sorted(fixed):                                         # a fixed holiday on a weekend moves to the next working day that is free
        if _is_weekend(d):
            s = d + timedelta(days=1)
            while _is_weekend(s) or s in hol:
                s += timedelta(days=1)
            hol[s] = {"name_th": "วันหยุดชดเชย" + name, "basis": "rule-substitute"}
    return hol


def holiday_on(d: date) -> dict | None:
    return _year_holidays(d.year).get(d) or _year_holidays(d.year - 1).get(d)


def is_off(d: date) -> bool:
    return _is_weekend(d) or holiday_on(d) is not None


def day_type(d: date) -> str:
    return "holiday" if is_off(d) else "working"


def to_date(now: float | None = None) -> date:
    return datetime.fromtimestamp(time.time() if now is None else now, TH).date()


def coverage(year: int) -> dict:
    has = year in _extra()
    return {"year": year, "extraFile": has,
            "note": None if has else f"ยังไม่มีรายการวันพระ/วันหยุดพิเศษของปี {year} ในไฟล์ปฏิทิน: ระบบรู้แค่วันหยุดตามวันที่คงที่ จึงอาจมองวันหยุดบางวันเป็นวันทำงาน"}


def _run(d: date) -> tuple:
    """(first day, last day, length) of the stretch of consecutive days off that contains d (d must be a day off)."""
    a = b = d
    while is_off(a - timedelta(days=1)):
        a -= timedelta(days=1)
    while is_off(b + timedelta(days=1)):
        b += timedelta(days=1)
    return a, b, (b - a).days + 1


def _long_weekend(d: date) -> dict | None:
    """Where d sits relative to a stretch of >= LONG_RUN days off: the eve (outbound exodus), during, or the first working day back (return)."""
    if is_off(d):
        a, b, n = _run(d)
        if n >= LONG_RUN:
            return {"days": n, "from": a.isoformat(), "to": b.isoformat(), "position": "during", "dayNo": (d - a).days + 1}
        return None
    nxt = d + timedelta(days=1)
    if is_off(nxt):
        a, b, n = _run(nxt)
        if n >= LONG_RUN:
            return {"days": n, "from": a.isoformat(), "to": b.isoformat(), "position": "eve"}
    prv = d - timedelta(days=1)
    if is_off(prv):
        a, b, n = _run(prv)
        if n >= LONG_RUN:
            return {"days": n, "from": a.isoformat(), "to": b.isoformat(), "position": "return"}
    return None


def events_near(d: date, before: int = 1, after: int = 3) -> list:
    out = []
    for r in _extra().get(d.year, []) + (_extra().get(d.year + 1, []) if d.month == 12 else []):
        if r.get("kind") != "event":
            continue
        s, e = _d(r["date"]), _d(r.get("until") or r["date"])
        if s and e and s <= d + timedelta(days=after) and e >= d - timedelta(days=before):
            out.append({"from": s.isoformat(), "to": e.isoformat(), "name_th": r.get("name_th", ""), "note_th": r.get("note_th", ""), "source": r.get("source")})
    return out


def info(now: float | None = None) -> dict:
    """Everything the rest of the system (and the UI) needs to know about today."""
    d = to_date(now)
    h, ht = holiday_on(d), holiday_on(d + timedelta(days=1))
    return {"date": d.isoformat(), "weekday": d.weekday(), "dayType": day_type(d), "isWeekend": _is_weekend(d),
            "holiday": dict(h, date=d.isoformat()) if h else None,
            "tomorrow": {"date": (d + timedelta(days=1)).isoformat(), "dayType": day_type(d + timedelta(days=1)), "holiday": ht},
            "longWeekend": _long_weekend(d), "events": events_near(d), "coverage": coverage(d.year)}


def context_for_ai(now: float | None = None) -> dict:
    """Short, number-light summary for the AI prompt: only facts from this module, never an inference about traffic."""
    i = info(now)
    out = {"dayType": i["dayType"], "date": i["date"]}
    if i["holiday"]:
        out["holiday_th"] = i["holiday"]["name_th"]
    if i["tomorrow"]["holiday"]:
        out["tomorrowHoliday_th"] = i["tomorrow"]["holiday"]["name_th"]
    if i["longWeekend"]:
        lw = i["longWeekend"]
        out["longWeekend"] = {"days": lw["days"], "position": lw["position"]}
    if i["events"]:
        out["events_th"] = [(e["name_th"] + (" · " + e["note_th"] if e["note_th"] else ""))[:240] for e in i["events"][:3]]
    if i["coverage"]["note"]:
        out["calendarGap_th"] = i["coverage"]["note"]
    return out
