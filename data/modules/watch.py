"""watch module: while driving a long trip, re-check the road ahead and say when something changed enough to act on. Stdlib only.

Split of work (on purpose): THIS module decides, with fixed thresholds, whether to stay or switch and which incidents are new. The AI is only asked afterwards to
comment on that decision (its own ranking is shown next to ours, never allowed to override it), so an alert can never be an invention of the model.

One check = one fresh route request from the driver's CURRENT position to the destination (trip.directions: OSRM demo server + Open-Meteo weather, live iTIC/crowd factors).
That sends the current position out every time, so the page only does it after the driver switches watching on, and at most every WATCH_MIN_INTERVAL_S.

Decision rules:
  * the route the driver is on is found among the fresh routes by overlap of the remaining path (>= SAME_ROAD of its points within NEAR_M of it); if none matches we say so and do not compare;
  * an alternative counts only if it is clearly a different road (overlap < SAME_ROAD) and saves >= max(MIN_GAIN_S, MIN_GAIN_FRAC x the remaining time of staying);
  * a saving must be seen on STREAK checks in a row for the same alternative before 'switch' is announced (one noisy feed read must not flip the advice); until then it is 'consider' and silent;
  * under MIN_REMAIN_M left, never suggest a change (a detour cannot pay back);
  * an incident is 'new' if its id was not in `seenIds` (what the driver already knew) and it lies ahead on the road being driven.
"""
from __future__ import annotations

import time

from ..schema import ModelError
from . import trip

NEAR_M = 80.0
SAME_ROAD = 0.6
MIN_GAIN_S = 300
MIN_GAIN_FRAC = 0.08
STREAK = 2
MIN_REMAIN_M = 3000
MIN_NEW_DELAY_S = 120            # a new incident is worth an alert only if the crude model says it costs at least this
MAX_PTS = 80
WATCH_MIN_INTERVAL_S = 120


def _thin(path: list, n: int = MAX_PTS) -> list:
    if len(path) <= n:
        return [(p[0], p[1], p[2] if len(p) > 2 else 0.0) for p in path]
    step = (len(path) - 1) / (n - 1)
    return [(path[round(i * step)][0], path[round(i * step)][1], path[round(i * step)][2] if len(path[round(i * step)]) > 2 else 0.0) for i in range(n)]


def overlap(cur: list, cand: list) -> float:
    """Share of the candidate's (thinned) points that lie within NEAR_M of the current remaining path."""
    c = _thin(cur, 150)
    if len(c) < 2:
        return 0.0
    pts = _thin(cand)
    near = 0
    for lon, lat, _s in pts:
        d, _at = trip._along(c, lat, lon)
        near += d <= NEAR_M
    return near / len(pts)


def _min(r: dict) -> float:
    return (r.get("durationWithIncidentS") or r["durationS"]) / 60.0


def assess(current_path: list, routes: list, seen_ids=(), prev: dict | None = None, remaining_m: float | None = None) -> dict:
    """Pure. current_path = remaining path of the road being driven ([lon, lat, ...]); routes = fresh routes from the current position (trip.directions output)."""
    if not isinstance(current_path, list) or len(current_path) < 2:
        raise ModelError("SCENARIO_INVALID", "currentPath needs at least two points")
    if not isinstance(routes, list) or not routes:
        raise ModelError("SCENARIO_INVALID", "no fresh routes to compare")
    seen = {str(x) for x in (seen_ids or [])}
    prev = prev if isinstance(prev, dict) else {}
    ov = [overlap(current_path, r["path"]) for r in routes]
    ci = max(range(len(routes)), key=lambda i: ov[i])
    out = {"action": "stay", "continueIndex": None, "continueMin": None, "alternatives": [], "newIncidents": [], "streak": 0, "candidate": None, "seenIds": sorted(seen)}
    remaining = remaining_m if isinstance(remaining_m, (int, float)) else routes[0].get("lengthM")
    if ov[ci] < SAME_ROAD:
        out["reason_th"] = "ไม่พบเส้นทางที่ตรงกับถนนที่กำลังขับอยู่ในผลใหม่ จึงยังไม่เปรียบเทียบ"
        return out
    cont = routes[ci]
    out.update(continueIndex=ci, continueMin=round(_min(cont), 1))
    new = []
    for f in cont.get("factors", []):
        fid = str(f.get("id"))
        if f.get("source") in ("itic", "crowd") and f.get("verified") and (f.get("delayS") or 0) >= MIN_NEW_DELAY_S and fid not in seen:
            new.append({"id": fid, "kind_th": f.get("kind_th"), "title": (f.get("title") or "")[:60], "atKm": round((f.get("atM") or 0) / 1000, 1), "delayMin": round(f["delayS"] / 60, 1)})
    out["newIncidents"] = new
    out["seenIds"] = sorted(seen | {str(f.get("id")) for f in cont.get("factors", []) if f.get("id") is not None})
    if remaining is not None and remaining < MIN_REMAIN_M:
        out["reason_th"] = "ใกล้ถึงแล้ว: เปลี่ยนเส้นไม่คุ้ม"
        return out
    best = None
    for i, r in enumerate(routes):
        if i == ci or ov[i] >= SAME_ROAD:
            continue
        gain = _min(cont) - _min(r)
        out["alternatives"].append({"index": i, "label_th": r.get("label_th", ""), "min": round(_min(r), 1), "gainMin": round(gain, 1), "extraKm": round((r["lengthM"] - cont["lengthM"]) / 1000, 1)})
        if best is None or gain > best[0]:
            best = (gain, i, r)
    need = max(MIN_GAIN_S / 60.0, MIN_GAIN_FRAC * _min(cont))
    if best and best[0] >= need:
        sig = f"{round(best[2]['lengthM'] / 500)}:{round(_min(best[2]) / 3)}"                       # same alternative across checks, tolerant of small drift
        streak = prev.get("streak", 0) + 1 if prev.get("candidate") == sig else 1
        out.update(candidate=sig, streak=streak, bestIndex=best[1], gainMin=round(best[0], 1))
        if streak >= STREAK:
            out["action"] = "switch"
            out["reason_th"] = f"ทางอื่นเร็วกว่าเส้นที่ขับอยู่ราว {round(best[0])} นาที (เห็นตรงกัน {streak} ครั้งติด)"
        else:
            out["action"] = "consider"
            out["reason_th"] = f"พบทางที่อาจเร็วกว่า {round(best[0])} นาที รอยืนยันอีกครั้งก่อนแจ้ง"
    elif new:
        out["action"] = "incident"
        out["reason_th"] = f"มีเหตุใหม่บนเส้นที่ขับอยู่ {len(new)} จุด แต่ไม่มีทางอื่นที่ดีกว่าอย่างมีนัยสำคัญ"
    else:
        out["reason_th"] = "เส้นที่ขับอยู่ยังเหมาะสม ไม่มีเหตุใหม่ที่กระทบ"
    if out["action"] == "switch" and new:
        out["reason_th"] += f" · มีเหตุใหม่บนเส้นเดิม {len(new)} จุด"
    return out


_last = {"t": 0.0}


def check(body: dict) -> dict:
    """One watch check: fresh routes from the current position, assessed. Rate limited (a request spends the OSRM demo server and sends the position out)."""
    if not isinstance(body, dict):
        raise ModelError("SCENARIO_INVALID", "body must be an object")
    now = time.time()
    if now - _last["t"] < WATCH_MIN_INTERVAL_S - 5:
        raise ModelError("RATE_LIMITED", "ตรวจเส้นทางถี่เกินไป (ขั้นต่ำทุก 2 นาที)")
    _last["t"] = now
    res = trip.directions(body.get("from"), body.get("to"))
    a = assess(body.get("currentPath"), res["routes"], body.get("seenIds"), body.get("prev"), body.get("remainingM"))
    a["checkedAt"] = round(now)
    return {"assessment": a, "routes": res["routes"], "notes": res.get("notes", []), "attribution": res.get("attribution")}
