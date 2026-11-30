"""Crowd module: Waze-style road-condition reports (anonymous, expiring, community-confirmed). Stdlib only.

Honest limits: reports are UNVERIFIED claims from whoever submits them. A report is shown as "confirmed" only after >= 2 distinct
other voters confirm it; it expires (type-specific default lifetime, extended slightly by confirmations) and is removed when
"gone" votes outweigh confirmations. Lifetimes and the what-if capacity factors per type are placeholders, not measurements.
Privacy: no accounts, no IP stored, no GPS trace. Only the reported place is saved; voters are kept as salted hashes to stop double voting.
Storage: one JSON file (atomic replace); capped at MAX_REPORTS.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque

from ..schema import ModelError

# type -> (label_th, default lifetime seconds, what-if capacity factor if used as a simulation incident)
TYPES = {"accident": ("อุบัติเหตุ", 3600, 0.3), "stopped_vehicle": ("รถเสีย/จอดขวาง", 2700, 0.5), "obstacle": ("สิ่งกีดขวาง", 2700, 0.5),
         "flood": ("น้ำท่วมขัง", 7200, 0.3), "pothole": ("หลุม/ถนนชำรุด", 604800, 0.8), "roadwork": ("ซ่อมถนน", 86400, 0.5),
         "checkpoint": ("ด่านตรวจ", 3600, 0.7), "congestion": ("รถติด", 1800, 0.6), "other": ("อื่น ๆ", 1800, 0.7)}
MAX_REPORTS, MAX_NOTE, DEDUP_M, CONFIRM_EXTEND_S, CONFIRMED_AT = 5000, 140, 60.0, 1800, 2
RATE_N, RATE_WINDOW_S = 20, 600
_lock = threading.Lock()
_rate: dict = defaultdict(deque)
_cfg = {"path": os.environ.get("TN_CROWD_DB") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "crowd", "reports.json")}


def configure(path: str):
    _cfg["path"] = path


def _load():
    p = os.path.abspath(_cfg["path"])
    if not os.path.exists(p):
        return {"salt": secrets.token_hex(8), "reports": []}
    with open(p, encoding="utf8") as f:
        return json.load(f)


def _save(db):
    p = os.path.abspath(_cfg["path"])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(db, f, ensure_ascii=False)
    os.replace(tmp, p)


def _h(db, voter, rid):
    return hashlib.sha256(f"{db['salt']}|{voter}|{rid}".encode()).hexdigest()[:20]


def _dist(a, b, c, d):
    k = math.cos(math.radians((a + c) / 2))
    return math.hypot((b - d) * k * 111320.0, (a - c) * 110574.0)


def _public(r, now):
    conf = r["confirm"]
    return {"id": r["id"], "type": r["type"], "label_th": TYPES[r["type"]][0], "lat": r["lat"], "lon": r["lon"], "note": r["note"], "createdAt": r["createdAt"],
            "ageSeconds": int(now - r["createdAt"]), "expiresInSeconds": int(r["expiresAt"] - now), "confirmations": conf, "goneVotes": r["gone"],
            "status": "confirmed" if conf >= CONFIRMED_AT else "unverified", "simFactor": TYPES[r["type"]][2]}


def _active(r, now):
    return r["expiresAt"] > now and not (r["gone"] >= 3 and r["gone"] > r["confirm"])


def _voter(v):
    if not isinstance(v, str) or not 8 <= len(v) <= 80:
        raise ModelError("SCENARIO_INVALID", "voterId (random browser id, 8-80 chars) required")
    return v


def create(d: dict, client: str = "local", now: float | None = None) -> dict:
    now = time.time() if now is None else now
    t = d.get("type")
    if t not in TYPES:
        raise ModelError("SCENARIO_INVALID", f"type must be one of {sorted(TYPES)}")
    try:
        lat, lon = float(d["lat"]), float(d["lon"])
    except (KeyError, TypeError, ValueError):
        raise ModelError("SCENARIO_INVALID", "lat/lon required")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or math.isnan(lat + lon):
        raise ModelError("SCENARIO_INVALID", "lat/lon out of range")
    voter = _voter(d.get("voterId"))
    note = re.sub(r"[\x00-\x1f\x7f]", " ", str(d.get("note") or "")).strip()[:MAX_NOTE]
    with _lock:
        q = _rate[client]
        while q and now - q[0] > RATE_WINDOW_S:
            q.popleft()
        if len(q) >= RATE_N:
            raise ModelError("RATE_LIMITED", f"too many reports (max {RATE_N} per {RATE_WINDOW_S // 60} minutes)")
        db = _load()
        for r in db["reports"]:                                    # same kind of report right here -> count as a confirmation, not a duplicate
            if r["type"] == t and _active(r, now) and _dist(lat, lon, r["lat"], r["lon"]) <= DEDUP_M:
                hv = _h(db, voter, r["id"])
                if hv != r["author"] and hv not in r["voters"]:
                    r["voters"].append(hv); r["confirm"] += 1; r["expiresAt"] = min(r["expiresAt"] + CONFIRM_EXTEND_S, r["createdAt"] + 3 * TYPES[t][1])
                    q.append(now); _save(db)
                return dict(_public(r, now), merged=True)
        rid = "r" + secrets.token_hex(5)
        r = {"id": rid, "type": t, "lat": round(lat, 6), "lon": round(lon, 6), "note": note, "createdAt": now, "expiresAt": now + TYPES[t][1],
             "confirm": 0, "gone": 0, "voters": [], "author": ""}
        r["author"] = _h(db, voter, rid)
        db["reports"].append(r)
        db["reports"] = [x for x in db["reports"] if now - x["expiresAt"] < 86400][-MAX_REPORTS:]
        q.append(now); _save(db)
        return dict(_public(r, now), merged=False)


def listing(bbox=None, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    if bbox is not None:
        try:
            s, w, n, e = (float(x) for x in bbox)
        except (TypeError, ValueError):
            raise ModelError("SCENARIO_INVALID", "bbox must be [south, west, north, east]")
        if n - s > 0.5 or e - w > 0.5:
            raise ModelError("SCENARIO_INVALID", "bbox too large (max 0.5 degrees per side)")
    with _lock:
        db = _load()
    out = [_public(r, now) for r in db["reports"] if _active(r, now) and (bbox is None or (s <= r["lat"] <= n and w <= r["lon"] <= e))]
    return {"reports": sorted(out, key=lambda r: r["createdAt"], reverse=True)[:500], "notice": "รายงานจากผู้ใช้ทั่วไป ยังไม่ผ่านการตรวจสอบจากหน่วยงาน"}


def vote(d: dict, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    kind = d.get("vote")
    if kind not in ("confirm", "gone"):
        raise ModelError("SCENARIO_INVALID", "vote must be 'confirm' or 'gone'")
    voter = _voter(d.get("voterId"))
    with _lock:
        db = _load()
        r = next((x for x in db["reports"] if x["id"] == d.get("id")), None)
        if r is None or not _active(r, now):
            raise ModelError("NOT_FOUND", "report not found or expired")
        hv = _h(db, voter, r["id"])
        if hv == r["author"]:
            raise ModelError("SCENARIO_INVALID", "the reporter cannot vote on their own report")
        if hv in r["voters"]:
            raise ModelError("SCENARIO_INVALID", "already voted on this report")
        r["voters"].append(hv)
        if kind == "confirm":
            r["confirm"] += 1; r["expiresAt"] = min(r["expiresAt"] + CONFIRM_EXTEND_S, r["createdAt"] + 3 * TYPES[r["type"]][1])
        else:
            r["gone"] += 1
        _save(db)
        return dict(_public(r, now), cleared=not _active(r, now))

