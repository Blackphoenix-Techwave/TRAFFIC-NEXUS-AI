"""Hour-of-day prior: how much slower than free flow a Bangkok-metro trip typically is at each hour. Stdlib only.

This is a plain ASSUMPTION table, written from general knowledge of Bangkok traffic. It was NOT measured by this project and NOT copied from Google,
TomTom or any other provider (their terms forbid that). Its jobs:
  1. give an honest "typical for this hour" range next to the free-flow time (our ETA is known to run low in the city),
  2. be the starting point (prior) that the user's own trips (ledger) then correct, see calibrate.py,
  3. make departure-time comparison meaningful where no other time-of-day data exists.
It applies only inside the Bangkok metro box and never changes the route ranking (same factor for every candidate).
"""
from __future__ import annotations

import math

# average speed as a fraction of free-flow speed, index = hour 0..23 (Thailand local time)
RATIO = {
    "working": [0.95, 0.95, 0.95, 0.95, 0.95, 0.90, 0.75, 0.55, 0.50, 0.60, 0.70, 0.70, 0.70, 0.70, 0.70, 0.65, 0.55, 0.45, 0.45, 0.55, 0.70, 0.80, 0.90, 0.95],
    "holiday": [0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.90, 0.85, 0.85, 0.80, 0.78, 0.75, 0.72, 0.72, 0.72, 0.72, 0.72, 0.75, 0.75, 0.78, 0.80, 0.85, 0.90, 0.95],
}
METRO = (13.45, 100.28, 14.15, 100.98)          # south, west, north, east: Bangkok and the inner ring (rough box)
BANDS = (("night", 0, 5), ("am_peak", 6, 9), ("midday", 10, 15), ("pm_peak", 16, 19), ("evening", 20, 23))


def in_metro(lat: float, lon: float) -> bool:
    return METRO[0] <= lat <= METRO[2] and METRO[1] <= lon <= METRO[3]


def multiplier(hour: int, day_type: str) -> float:
    """typical time / free-flow time (>= 1)."""
    r = RATIO.get(day_type, RATIO["working"])[int(hour) % 24]
    return 1.0 / r


def band_log_multiplier(band: str, day_type: str) -> float:
    for name, lo, hi in BANDS:
        if name == band:
            return sum(math.log(multiplier(h, day_type)) for h in range(lo, hi + 1)) / (hi - lo + 1)
    return 0.0


def route_in_metro(path) -> bool:
    if not path:
        return False
    p = path[len(path) // 2]
    return in_metro(p[1], p[0])


def annotate(routes: list, hour: int, day_type: str) -> None:
    """Add `hourPrior` to routes inside the metro box: free-flow time, typical time for this hour, and the plain-language basis.

    typical = max(model time incl. live factors, free-flow x multiplier + non-rush live delay): taking the larger never double counts the OTP
    rush-hour delay the local planner may already have added, and never lowers the model's own estimate.
    """
    m = multiplier(hour, day_type)
    for r in routes:
        if not route_in_metro(r.get("path")) or not r.get("durationS"):
            continue
        free, model = float(r["durationS"]), float(r.get("durationWithIncidentS", r["durationS"]))
        extra = max(0.0, float(r.get("delayS", 0)) - float(r.get("rushDelayS", 0)))
        typical = max(model, free * m + extra)
        r["hourPrior"] = {"multiplier": round(m, 2), "freeFlowS": round(free), "modelS": round(model), "typicalS": round(typical), "hour": hour, "dayType": day_type,
                          "assumption": True,
                          "note_th": f"ค่ากลางตามชั่วโมง {hour:02d}:00 ({'วันทำงาน' if day_type == 'working' else 'วันหยุด'}) ในกรุงเทพฯ: โดยทั่วไปช้ากว่าไม่มีรถติดประมาณ {m:.1f} เท่า "
                                     "เป็นค่าสมมติของเรา ไม่ได้วัด ใช้เป็นช่วงประมาณการ ไม่ใช่เวลาถึงแน่นอน"}


def curve() -> dict:
    return {d: [round(multiplier(h, d), 2) for h in range(24)] for d in RATIO}
