"""Ledger module: the ground truth the whole 'smart' part learns from -- real trip durations next to what we predicted. Stdlib only.

Why it exists: every provider whose data would make us smarter (TomTom, Google, AMap, iTIC video) forbids storing it or training on it. The one data
source we may always keep and learn from is what the user themselves experienced. So: predicted vs actual, per trip, on this computer only.

Privacy by construction: no coordinates are stored. A start point sent by the caller is reduced to a ~11 km grid cell (0.1 deg) and discarded; names, routes,
streets, device ids are never stored. File: data/trips/trips.jsonl (git-ignored); `clear()` deletes it. Simulated drives are refused (they would teach the
model about its own assumptions). Sources: 'gps' (navigation finished on a real GPS fix) or 'manual' (the user types the real duration afterwards).
"""
from __future__ import annotations

import json
import os
import threading
import time

from ..schema import ModelError

DIR = os.environ.get("TN_LEDGER_DIR") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "trips")
MAX_RECORDS = 20000
SOURCES = ("gps", "manual")
DAYTYPES = ("working", "holiday")
MODES = ("plan", "trip")
RATIO_MIN, RATIO_MAX = 0.2, 8.0          # actual / predicted outside this is a typo or a broken trace, not data
_lock = threading.Lock()


def _file() -> str:
    return os.path.join(os.path.abspath(DIR), "trips.jsonl")


def _num(rec, key, lo, hi, integer=False):
    v = rec.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or not lo <= v <= hi:
        raise ModelError("SCENARIO_INVALID", f"{key} must be a number within [{lo}, {hi}]")
    return int(v) if integer else float(v)


def validate(rec: dict, now: float | None = None) -> dict:
    """-> the record exactly as it will be stored (whitelisted fields, coordinates reduced to a coarse cell)."""
    if not isinstance(rec, dict):
        raise ModelError("SCENARIO_INVALID", "record must be an object")
    src = rec.get("source")
    if src == "sim":
        raise ModelError("SCENARIO_INVALID", "simulated drives are not recorded (they would only teach the model its own assumptions)")
    if src not in SOURCES or rec.get("dayType") not in DAYTYPES or rec.get("mode") not in MODES:
        raise ModelError("SCENARIO_INVALID", f"source must be one of {SOURCES}, dayType one of {DAYTYPES}, mode one of {MODES}")
    pred, act = _num(rec, "predictedS", 60, 3 * 86400), _num(rec, "actualS", 60, 3 * 86400)
    length = _num(rec, "lengthM", 200, 3_000_000)
    ratio = act / pred
    if not RATIO_MIN <= ratio <= RATIO_MAX:
        raise ModelError("SCENARIO_INVALID", f"actual/predicted = {ratio:.2f} is outside {RATIO_MIN}-{RATIO_MAX}: check the minutes you typed")
    out = {"ts": round(now if now is not None else time.time()), "source": src, "mode": rec["mode"], "hour": _num(rec, "hour", 0, 23, True), "dayType": rec["dayType"],
           "lengthM": round(length), "predictedS": round(pred), "actualS": round(act), "freeFlowS": round(_num(rec, "freeFlowS", 1, 3 * 86400)) if rec.get("freeFlowS") is not None else None,
           "factors": _num(rec, "factors", 0, 200, True) if rec.get("factors") is not None else 0, "candidate": str(rec.get("candidate") or "")[:20]}
    if rec.get("startLat") is not None and rec.get("startLon") is not None:
        la, lo = _num(rec, "startLat", -90, 90), _num(rec, "startLon", -180, 180)
        out["cell"] = f"{round(la, 1):.1f},{round(lo, 1):.1f}"                # ~11 km: where in the country, not where the person is
    return out


def add(rec: dict, now: float | None = None) -> dict:
    out = validate(rec, now)
    with _lock:
        os.makedirs(os.path.abspath(DIR), exist_ok=True)
        n = _count_unlocked()
        if n >= MAX_RECORDS:
            raise ModelError("CONSTRAINT_CONFLICT", f"ledger is full ({MAX_RECORDS} trips): clear it or export first")
        with open(_file(), "a", encoding="utf8") as f:
            f.write(json.dumps(out, ensure_ascii=False) + "\n")
    return {"stored": out, "count": n + 1}


def _count_unlocked() -> int:
    try:
        with open(_file(), encoding="utf8") as f:
            return sum(1 for _ in f)
    except OSError:
        return 0


def load() -> list:
    out = []
    try:
        with open(_file(), encoding="utf8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                    if isinstance(r, dict) and r.get("source") in SOURCES:
                        out.append(r)
                except json.JSONDecodeError:
                    continue                                  # a torn line must never poison the whole history
    except OSError:
        pass
    return out


def clear() -> dict:
    with _lock:
        n = _count_unlocked()
        try:
            os.remove(_file())
        except OSError:
            pass
    return {"deleted": n}


def summary() -> dict:
    rows = load()
    by = {"gps": 0, "manual": 0}
    for r in rows:
        by[r["source"]] += 1
    return {"count": len(rows), "bySource": by, "oldest": min((r["ts"] for r in rows), default=None), "newest": max((r["ts"] for r in rows), default=None),
            "storedFields": ["ts", "source", "mode", "hour", "dayType", "lengthM", "predictedS", "actualS", "freeFlowS", "factors", "candidate", "cell (~11 km grid)"],
            "path": "data/trips/trips.jsonl", "note": "ไม่เก็บพิกัด ชื่อสถานที่ หรือเส้นทาง · ลบได้ทั้งหมดด้วยปุ่มลบ"}
