"""Departure-time comparison: the same trip, evaluated as if leaving now / +30 / +60 / +90 / +120 / +180 minutes.

What changes with the departure time (and only this):
  * the hour and day type used for the OTP camera statistics (local plan mode only),
  * iTIC incidents / crowd reports that will have ended by then drop out (the feed's own stop time, not a forecast),
  * the weather forecast at the time each stretch is reached.
NOT modelled: how today's traffic will actually build up or clear, TomTom data (display-only licence), signals. The absolute minutes inherit the
known low bias of the base model, so the useful output is the *difference between departure times*, not the minutes themselves.
"""
from __future__ import annotations

import time

from . import plan, trip

OFFSETS = (0, 30, 60, 90, 120, 180)
MIN_GAIN_S = 180           # waiting must save at least this much (and 5%) before we say "leave later"


def _row(off: int, t: float, res: dict) -> dict:
    h, dt = plan.bangkok_hour_and_daytype(t)
    rs = res["routes"]
    best = min(rs, key=lambda r: r.get("durationWithIncidentS", r["durationS"]))
    def sec(r):                       # learned (own trips) > hour prior (assumption) > raw model
        c = r.get("calibrated") or {}
        if c.get("applied"):
            return c["medianS"]
        return (r.get("hourPrior") or {}).get("typicalS", r.get("durationWithIncidentS", r["durationS"]))
    basis = "learned" if (best.get("calibrated") or {}).get("applied") else "prior" if best.get("hourPrior") else "model"
    return {"offsetMin": off, "departTs": round(t), "hour": h, "dayType": dt, "bestIndex": rs.index(best), "bestLabel": best.get("label_th", ""),
            "basis": basis, "modelMinutes": round(best.get("durationWithIncidentS", best["durationS"]) / 60, 1), "minutes": round(sec(best) / 60, 1), "delayMin": round(best.get("delayS", 0) / 60, 1), "factors": len(best.get("factors", [])),
            "routes": [{"label": r.get("label_th", ""), "minutes": round(sec(r) / 60, 1)} for r in rs]}


def summarize(rows: list[dict]) -> dict:
    now = rows[0]
    best = min(rows, key=lambda r: r["minutes"])
    gain_s = (now["minutes"] - best["minutes"]) * 60
    if best["offsetMin"] == 0 or gain_s < MIN_GAIN_S or gain_s < 0.05 * now["minutes"] * 60:
        advice = "ออกตอนนี้ได้เลย: การรอไม่ช่วยให้เร็วขึ้นอย่างมีนัยสำคัญตามข้อมูลที่ระบบมี"
        verdict = "now"
    else:
        advice = f"ออกอีก {best['offsetMin']} นาที น่าจะเร็วกว่าออกตอนนี้ราว {round(gain_s / 60)} นาที (ไม่รวมเวลาที่รอ) ตามเหตุที่คาดว่าจบและอากาศ"
        verdict = "later"
    return {"verdict": verdict, "bestOffsetMin": best["offsetMin"], "gainMin": round(max(gain_s, 0) / 60, 1), "advice_th": advice}


def _wrap(rows: list[dict], notes: list[str]) -> dict:
    return {"rows": rows, **summarize(rows), "notes": notes + [
        "ใช้ข้อมูลที่มีเฉพาะที่ระบบรู้ (เหตุสดที่ฟีดระบุเวลาจบ, พยากรณ์อากาศ, สถิติกล้อง OTP, และในกรุงเทพฯ ใช้ค่ากลางตามชั่วโมงที่เป็นสมมติฐานของเรา หรือประวัติเที่ยวจริงของคุณถ้ามีพอ) ไม่ใช่การพยากรณ์รถติด",
        "ตัวเลขนาทีมีแนวโน้มต่ำกว่าจริง ให้ดูส่วนต่างระหว่างเวลาออก มากกว่าตัวเลขเดี่ยว",
        "ข้อมูล TomTom ไม่ได้นำมาคิด (เงื่อนไขสิทธิ์: แสดงอย่างเดียว)"]}


def local(network: dict, src: str, dst: str, incident_edge=None, factor=None, now: float | None = None, offsets=OFFSETS, **inject) -> dict:
    base = time.time() if now is None else now
    rows = []
    for off in offsets:
        t = base + off * 60
        h, dt = plan.bangkok_hour_and_daytype(t)
        live = inject["live_fn"](t) if inject.get("live_fn") else None
        wx_fn = (lambda rts, t=t: inject["wx_fn"](rts, t)) if inject.get("wx_fn") else None
        res = plan.routes(network, src, dst, incident_edge, factor, now=t, live=live, wx_fn=wx_fn, otp_rows=inject.get("otp_rows"), hour=h, date_type=dt, depart_ts=t)
        rows.append(_row(off, t, res))
    return _wrap(rows, [])


def long_trip(src: dict, dst: dict, now: float | None = None, offsets=OFFSETS) -> dict:
    base = time.time() if now is None else now
    rows = []
    for off in offsets:
        t = base + off * 60
        rows.append(_row(off, t, trip.directions(src, dst, at=t)))
    return _wrap(rows, ["โหมดเดินทางไกลไม่มีสถิติกล้อง OTP: ความต่างตามเวลามาจากเหตุที่จบและอากาศเท่านั้น จึงมักต่างกันน้อย"])
