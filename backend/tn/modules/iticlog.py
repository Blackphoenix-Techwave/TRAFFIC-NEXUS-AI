"""iticlog module: watch the iTIC incident feed over time and learn how long incidents REALLY last. Stdlib only.

Why: for the short-lived incidents (accidents, breakdowns) the feed's own `stop` time is not a clearing time. Checked on a live snapshot (2026-11-12, 29 active
events): every freshly reported accident/breakdown had stop = start + 60 min exactly (13:52 -> 14:52, 13:50:02 -> 14:50:02), a default; the long-running items
(floods, diversions, closures, events) carry planned end dates weeks or months away, which are real plans. So for the incidents that matter to a trip, 'ends at its
stop time' says nothing about when the road clears. What the feed does reveal, over time, is WHEN an incident disappears. This module records that and turns it
into a survival curve per incident kind.

Data and licence: the feed is CC-BY 4.0 (iTIC Foundation / Longdo Traffic); storing it for analysis is allowed with attribution, which `summary()` returns and the UI
shows. Stored: id, kind, severity, feed start time, observed lifetime, coarse location (3 decimals, ~110 m). Not stored: titles, descriptions, contributor names.
Files (git-ignored): data/itic-history/state.json (events being watched), closed.jsonl (finished events).

Reading the data honestly:
  * an incident can leave the feed because it was cleared OR because its feed `stop` passed. A disappearance within EXPIRE_SLACK_S of `stop` is 'expired': the true
    duration is unknown but at least that long (censored). The survival curve is Kaplan-Meier, which uses censored items correctly instead of dropping them.
  * only incidents first seen within FRESH_S of their feed start are used ('fresh'): an incident already hours old when we first saw it would bias the curve.
  * lifetime resolution is about one poll interval; downtime longer than MAX_GAP_S drops the watch list instead of inventing closures; a stale/failed fetch never closes anything.
Nothing is claimed below MIN_N fresh incidents of a kind: callers get None and keep their old assumption.
"""
from __future__ import annotations

import json
import os
import threading
import time

DIR = os.environ.get("TN_ITICLOG_DIR") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "itic-history")
POLL_S = 120
MISS_TO_CLOSE = 2          # absent from this many successful fetches in a row before we call it finished (feed hiccups)
MAX_GAP_S = 900            # watch list older than this is dropped (we were not looking)
FRESH_S = 300
EXPIRE_SLACK_S = 240
MIN_N = 20
MAX_CLOSED = 200000
ATTRIBUTION = "ที่มา: iTIC Foundation / Longdo Traffic (CC-BY 4.0) — ประวัติที่เก็บเป็นค่าสรุปการสังเกตของเครื่องนี้ ไม่ใช่ข้อมูลต้นฉบับ"
_lock = threading.Lock()


def _p(name):
    return os.path.join(os.path.abspath(DIR), name)


def _load_state() -> dict:
    try:
        with open(_p("state.json"), encoding="utf8") as f:
            s = json.load(f)
        if isinstance(s, dict) and isinstance(s.get("active"), dict):
            return s
    except (OSError, ValueError):
        pass
    return {"lastObserve": None, "active": {}, "gaps": 0}


def _save_state(s: dict):
    os.makedirs(os.path.abspath(DIR), exist_ok=True)
    tmp = _p("state.json.tmp")
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(s, f, ensure_ascii=False)
    os.replace(tmp, _p("state.json"))


def _hour_and_daytype(ts: float):
    from . import plan
    return plan.bangkok_hour_and_daytype(ts)


def observe(events: list, now: float | None = None, stale: bool = False) -> dict:
    """Feed one successful fetch (parsed events with _start/_stop) into the log. -> {opened, closed, active, skipped?}."""
    now = time.time() if now is None else now
    if stale:
        return {"skipped": "feed stale: nothing observed, nothing closed"}
    with _lock:
        st = _load_state()
        if st["lastObserve"] is not None and now - st["lastObserve"] > MAX_GAP_S:
            st = {"lastObserve": None, "active": {}, "gaps": st.get("gaps", 0) + 1}        # we were not watching: do not guess what happened meanwhile
        act = st["active"]
        seen, opened, closed = set(), 0, []
        for e in events:
            eid = str(e["id"])
            seen.add(eid)
            if eid in act:
                a = act[eid]
                a.update(lastSeen=now, miss=0, firstMiss=None, stop=max(a["stop"], e["_stop"]))
            else:
                act[eid] = {"icon": e.get("icon") or "", "severity": e.get("severity"), "startedAt": e["_start"], "stop": e["_stop"], "firstSeen": now, "lastSeen": now,
                            "miss": 0, "firstMiss": None, "lat": round(e["lat"], 3), "lon": round(e["lon"], 3)}
                opened += 1
        for eid in [k for k in act if k not in seen]:
            a = act[eid]
            if not a.get("miss"):
                a["firstMiss"] = now
            a["miss"] = a.get("miss", 0) + 1
            if a["miss"] >= MISS_TO_CLOSE:
                closed.append(_close(eid, act.pop(eid)))
        st["lastObserve"] = now
        _save_state(st)
        if closed:
            _append(closed)
    return {"opened": opened, "closed": len(closed), "active": len(act)}


def _close(eid: str, a: dict) -> dict:
    cleared = (a["lastSeen"] + (a.get("firstMiss") or a["lastSeen"])) / 2            # somewhere between the last time it was there and the first time it was not
    expired = cleared >= a["stop"] - EXPIRE_SLACK_S
    fresh = a["firstSeen"] - a["startedAt"] <= FRESH_S and a["startedAt"] <= a["firstSeen"] + FRESH_S
    h, dt = _hour_and_daytype(a["startedAt"])
    return {"eid": eid, "icon": a["icon"], "severity": a.get("severity"), "startedAt": round(a["startedAt"]), "durationS": max(0, round(cleared - a["startedAt"])),
            "expired": bool(expired), "fresh": bool(fresh), "hour": h, "dayType": dt, "lat": a["lat"], "lon": a["lon"]}


def _append(rows: list):
    os.makedirs(os.path.abspath(DIR), exist_ok=True)
    try:
        with open(_p("closed.jsonl"), encoding="utf8") as f:
            n = sum(1 for _ in f)
    except OSError:
        n = 0
    if n >= MAX_CLOSED:
        return
    with open(_p("closed.jsonl"), "a", encoding="utf8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def load_closed() -> list:
    out = []
    try:
        with open(_p("closed.jsonl"), encoding="utf8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                    if isinstance(r, dict) and isinstance(r.get("durationS"), (int, float)):
                        out.append(r)
                except ValueError:
                    continue                                   # a torn line must never poison the history
    except OSError:
        pass
    return out


def _km(rows: list) -> list:
    """Kaplan-Meier: [(t, S(t))] after each time at which at least one incident was cleared. Expired rows are censored (known to last >= their duration)."""
    pts = sorted((r["durationS"], not r["expired"]) for r in rows)
    n, S, curve, i = len(pts), 1.0, [], 0
    while i < len(pts):
        t = pts[i][0]
        j, d = i, 0
        while j < len(pts) and pts[j][0] == t:
            d += pts[j][1]
            j += 1
        if d:
            S *= 1 - d / (n - i)
        curve.append((t, S))
        i = j
    return curve


def _S(curve: list, t: float) -> float:
    s = 1.0
    for ts, v in curve:
        if ts <= t:
            s = v
        else:
            break
    return s


def _fresh(icon: str, rows: list | None = None) -> list:
    return [r for r in (load_closed() if rows is None else rows) if r.get("icon") == icon and r.get("fresh")]


def survival(icon: str, age_s: float, ahead_s: float, rows: list | None = None) -> dict | None:
    """P(an incident of this kind that is already `age_s` old is still there `ahead_s` later), from observed lifetimes. None when the evidence is not enough:
    fewer than MIN_N fresh incidents of the kind, or the question reaches past the longest lifetime ever observed (we then keep the 'it stays' assumption)."""
    fr = _fresh(icon, rows)
    if len(fr) < MIN_N or age_s is None or age_s < 0 or ahead_s < 0:
        return None
    longest = max(r["durationS"] for r in fr)
    if age_s + ahead_s > longest:
        return None
    curve = _km(fr)
    s_now = _S(curve, age_s)
    if s_now <= 0.05:
        return None
    return {"p": round(min(1.0, _S(curve, age_s + ahead_s) / s_now), 3), "n": len(fr), "basis": "observed"}


def summary(rows: list | None = None) -> dict:
    rows = load_closed() if rows is None else rows
    st = _load_state()
    by = {}
    for r in rows:
        by.setdefault(r.get("icon") or "?", []).append(r)
    kinds = {}
    for icon, rs in sorted(by.items()):
        fr = [r for r in rs if r.get("fresh")]
        cleared = [r for r in fr if not r["expired"]]
        row = {"closed": len(rs), "fresh": len(fr), "clearedBeforeStop": len(cleared), "expired": sum(1 for r in fr if r["expired"]), "enough": len(fr) >= MIN_N}
        if len(fr) >= MIN_N:
            c = _km(fr)
            med = next((t for t, s in c if s <= 0.5), None)
            row["medianMin"] = round(med / 60, 1) if med is not None else None
            row["medianNote"] = None if med is not None else "ยังไม่ถึงครึ่งหนึ่งของเหตุที่เคลียร์ก่อนหมดเวลาของฟีด จึงยังไม่มีค่ากลาง"
        kinds[icon] = row
    return {"incidentsClosed": len(rows), "watching": len(st["active"]), "lastObserve": st["lastObserve"], "gaps": st.get("gaps", 0),
            "oldest": min((r["startedAt"] for r in rows), default=None), "minN": MIN_N, "byKind": kinds, "attribution": ATTRIBUTION,
            "note": "ค่าเวลาที่เหตุอยู่ในฟีดเป็นการสังเกตของเครื่องนี้ (ความละเอียดราว 2 นาที) · เหตุที่หายตอนฟีดหมดเวลาไม่ถือว่าเคลียร์แล้ว"}


# ---------------- background watcher ----------------
_thread = {"t": None}


def poll_once() -> dict:
    from . import itic
    evs, stale, _t = itic.snapshot()
    return observe(evs, stale=stale)


def start_poller(interval: float = POLL_S):
    """One daemon thread, one cached request per interval to the public feed (itic.py keeps a 60 s cache, so this never adds more than one fetch per minute)."""
    if _thread["t"] is not None and _thread["t"].is_alive():
        return _thread["t"]

    def loop():
        while True:
            try:
                poll_once()
            except Exception:                                  # network down, disk full, anything: the watcher must never die or take the server with it
                pass
            time.sleep(interval)
    t = threading.Thread(target=loop, name="iticlog", daemon=True)
    t.start()
    _thread["t"] = t
    return t
