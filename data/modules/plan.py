"""Plan module: best-route analysis on the model's road graph that combines every live factor we are allowed to use. Stdlib only.

Inputs combined (each failing source is listed in `notes`, never silent):
  * road graph free-flow time (length / speed limit)                           -- OSM, speed limits are assumptions where untagged
  * live iTIC incidents + verified crowd reports near the roads                -- crude extra time, see trip.STRETCH_M
  * Open-Meteo forecast at the ETA of each stretch                             -- assumed slowdown table, see weather.SLOWDOWN
  * the user's own "what if" incident on one edge (optional scenario)
  * OTP CCTV statistics (Sep 2022 hourly mean speed per camera): cameras are snapped to the nearest road (<=100 m); for the current Bangkok hour and
    day type the observed speed is compared with that camera's own free-flow level (85th percentile of its hourly speeds) and the slowdown is applied to
    the snapped road and to same-named roads within RUSH_REACH_M of the camera. Direction/lane coverage of the CSV is unknown (assumed to match).
NOT combined, on purpose: TomTom (licence: display only, no derived results), checkpoints, signals. The response says so.

Candidates: free-flow shortest, live-aware shortest, scenario-avoid, and one diversity alternative. All are re-scored with the same factor model
(trip.apply_factors) so the ranking is by one comparable number, and each route carries a `breakdown` of where its time goes.
"""
from __future__ import annotations

import math

from ..schema import ModelError
from . import nav, trip
from .maps import _G, shortest_path

MAX_CANDIDATES = 4
DIVERSITY_PENALTY = 1.5
DIVERSITY_MAX_SLOWER = 1.6
RUSH_REACH_M = 400.0         # ASSUMPTION: a camera's observed slowdown also applies to same-named road this close to it
RUSH_SNAP_M = 100.0
RUSH_MIN_HOURS = 6           # a camera needs at least this many hours of speed data to define its own free-flow level
RUSH_MAX_PLAUSIBLE_KMH = 120
RUSH_MIN_RATIO = 0.2         # never assume more than 5x slower from one camera reading
RUSH_IGNORE_ABOVE = 0.95     # within 5 % of free-flow is noise
RUSH_STUCK_HOURS = 3         # the same hourly mean speed this many times = sensor floor/stuck value, not traffic


def _dist_to_polyline_m(pts, lat, lon):
    k = math.cos(math.radians(lat))
    best = 1e12
    for i in range(len(pts) - 1):
        ax, ay = (pts[i][0] - lon) * k * 111320, (pts[i][1] - lat) * 110574
        bx, by = (pts[i + 1][0] - lon) * k * 111320, (pts[i + 1][1] - lat) * 110574
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        t = max(0.0, min(1.0, -(ax * dx + ay * dy) / L)) if L else 0.0
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def _live_extra(network, g, items):
    """edge id -> extra seconds from VERIFIED live items within NEAR_M of the edge (same stretch model as trip.apply_factors)."""
    if not items:
        return {}
    geoms = {e["id"]: nav._geom(network, e) for e in network["edges"]}
    los = [p[0] for pts in geoms.values() for p in pts]
    las = [p[1] for pts in geoms.values() for p in pts]
    box = (min(los) - 0.003, min(las) - 0.003, max(los) + 0.003, max(las) + 0.003)
    extra = {}
    for it in items:
        if not it.get("verified") or not (box[0] <= it["lon"] <= box[2] and box[1] <= it["lat"] <= box[3]):
            continue
        f = max(0.05, min(1.0, it["simFactor"]))
        if f >= 1.0:
            continue
        for eid, pts in geoms.items():
            if eid not in g.edges or _dist_to_polyline_m(pts, it["lat"], it["lon"]) > trip.NEAR_M:
                continue
            e = g.edges[eid]
            stretch = min(e["lengthM"], trip.STRETCH_M)
            extra[eid] = max(extra.get(eid, 0.0), stretch / e["freeFlowSpeedMps"] * (1.0 / f - 1.0))
    return extra


def bangkok_hour_and_daytype(now: float | None = None):
    """(hour 0-23, 'working' | 'holiday') in Thailand local time. Holiday = weekend or a Thai public holiday (calendar_th: fixed-date holidays by rule, the rest from
    data/calendar/th-extra.json; a year missing from that file only knows the fixed-date ones)."""
    import time
    from datetime import datetime, timedelta, timezone
    from . import calendar_th
    t = datetime.fromtimestamp(now if now is not None else time.time(), timezone(timedelta(hours=7)))
    return t.hour, calendar_th.day_type(t.date())


def _rush(network, g, rows, hour, date_type):
    """-> (extra seconds per edge id, {edge id: info}, notes). Observed camera slowdown for this hour vs the camera's own free-flow level."""
    from . import otp
    extra, info, notes = {}, {}, []
    geoms = None
    for cam in otp.cameras_near(rows, network, RUSH_SNAP_M):
        try:
            prof = otp.profile(rows, cam["cameraId"], date_type)
        except ModelError:
            continue
        ok = sorted(h["speedKmh"] for h in prof["hours"] if h["speedKmh"] and 0 < h["speedKmh"] <= RUSH_MAX_PLAUSIBLE_KMH)
        now_h = next((h for h in prof["hours"] if h["hour"] == hour), None)
        if len(ok) < RUSH_MIN_HOURS or not now_h or not now_h["speedKmh"]:
            continue
        reps = {}
        for v in ok:
            reps[v] = reps.get(v, 0) + 1
        if reps and max(reps.values()) >= RUSH_STUCK_HOURS:
            notes.append(f"กล้อง {cam['name'][:40]}: ความเร็วเฉลี่ยซ้ำค่าเดิม ({max(reps, key=reps.get)} กม./ชม.) หลายชั่วโมง น่าจะเป็นค่าตายตัวของเซนเซอร์ ไม่ใช่สภาพจราจร จึงไม่นำมาคิด")
            continue
        ref = ok[min(len(ok) - 1, int(0.85 * len(ok)))]
        cur = now_h["speedKmh"]
        if cur > RUSH_MAX_PLAUSIBLE_KMH:
            notes.append(f"กล้อง {cam['name'][:40]}: ความเร็วชั่วโมงนี้ {cur} กม./ชม. ดูไม่สมเหตุสมผล จึงไม่นำมาคิด")
            continue
        ratio = max(RUSH_MIN_RATIO, min(1.0, cur / ref))
        if ratio > RUSH_IGNORE_ABOVE:
            continue
        geoms = geoms or {e["id"]: (nav._geom(network, e), e.get("name") or "") for e in network["edges"]}
        base_id = cam["edgeId"]
        name = (geoms.get(base_id) or (None, ""))[1]
        hit = {base_id, base_id + "~r"}
        if name:
            for eid, (pts, nm) in geoms.items():
                if nm == name and _dist_to_polyline_m(pts, cam["lat"], cam["lon"]) <= RUSH_REACH_M:
                    hit.add(eid)
        for eid in hit:
            if eid not in g.edges:
                continue
            sec = g.edges[eid]["lengthM"] / g.edges[eid]["freeFlowSpeedMps"] * (1.0 / ratio - 1.0)
            if sec > extra.get(eid, 0.0):
                extra[eid] = sec
                info[eid] = {"cam": cam, "ratio": ratio, "cur": cur, "ref": ref, "days": now_h["days"]}
    return extra, info, notes


def routes(network: dict, src: str, dst: str, incident_edge: str | None = None, factor: float | None = None, now: float | None = None,
           live=None, wx_fn=None, otp_rows=None, hour: int | None = None, date_type: str | None = None, depart_ts: float | None = None) -> dict:
    """Ranked candidate routes with a per-route time breakdown. `live` / `wx_fn` / `otp_rows` are injectable for tests."""
    nodes = {n["id"] for n in network["nodes"]}
    if src not in nodes or dst not in nodes or src == dst:
        raise ModelError("SCENARIO_INVALID", "from/to must be two different existing node ids")
    if incident_edge is not None and not (isinstance(factor, (int, float)) and 0 < factor <= 1):
        raise ModelError("SCENARIO_INVALID", "factor must be within (0, 1] when incidentEdge is given")
    g = _G(network)
    t0 = lambda eid: g.edges[eid]["lengthM"] / g.edges[eid]["freeFlowSpeedMps"]
    base = shortest_path(g, src, dst, t0)
    if base is None:
        raise ModelError("SCENARIO_INVALID", f"no route from {src} to {dst}")
    pen = {}
    if incident_edge is not None:
        b = incident_edge[:-2] if incident_edge.endswith("~r") else incident_edge
        pen = {k: 1.0 / factor for k in (b, b + "~r") if k in g.edges}
    items, problems = live if live is not None else trip._live_factors(now)
    extra = _live_extra(network, g, items)
    h_now, dt_now = bangkok_hour_and_daytype(now)
    hour = h_now if hour is None else hour
    date_type = date_type or dt_now
    rush, rush_info, rush_notes = {}, {}, []
    try:
        if otp_rows is None:
            from . import otp
            otp_rows = otp.load()["rows"]
        rush, rush_info, rush_notes = _rush(network, g, otp_rows, hour, date_type)
    except ModelError as ex:
        rush_notes.append("สถิติกล้อง OTP: " + ex.message)
    scen_cost = lambda eid: t0(eid) * pen.get(eid, 1.0)
    cost_all = lambda eid: scen_cost(eid) + extra.get(eid, 0.0) + rush.get(eid, 0.0)

    cands = [("free", base)]
    for name, cost in (("live", cost_all), ("scenario", scen_cost)):
        if name == "scenario" and not pen:
            continue
        p = shortest_path(g, src, dst, cost)
        if p and all(p != c[1] for c in cands):
            cands.append((name, p))
    best_so_far = shortest_path(g, src, dst, cost_all)
    used = set(best_so_far or [])
    div = shortest_path(g, src, dst, lambda eid: cost_all(eid) * (DIVERSITY_PENALTY if eid in used else 1.0))
    if div and all(div != c[1] for c in cands) and sum(cost_all(e) for e in div) <= DIVERSITY_MAX_SLOWER * sum(cost_all(e) for e in best_so_far):
        cands.append(("diversity", div))
    cands = cands[:MAX_CANDIDATES]

    rts = []
    for name, p in cands:
        d = nav._detail(network, p, {})
        d["manualDelayS"] = round(sum(t0(e) * (pen.get(e, 1.0) - 1.0) for e in p), 1)
        d["candidate"] = name
        d["rushDelayS"] = round(sum(rush.get(e, 0.0) for e in p), 1)
        d["_edges"] = list(p)
        rts.append(d)
    wx, wprob = None, []
    try:
        wx = (wx_fn or (lambda r: _weather(r, depart_ts)))(rts)
    except ModelError as ex:
        wprob.append("พยากรณ์อากาศ: " + ex.message)
    out = trip.apply_factors({"routes": rts, "notes": ["", ""], "attribution": "แผนที่: © OpenStreetMap contributors (ODbL)"}, (items, problems + wprob), wx)
    rs = out["routes"]
    for r in rs:
        f = r["factors"]
        part = lambda src_: round(sum(x["delayS"] for x in f if x["source"] == src_ and x.get("delayS")))
        r["breakdown"] = {"freeFlowS": round(r["durationS"]), "iticS": part("itic"), "crowdS": part("crowd"), "weatherS": part("weather"), "scenarioS": round(r["manualDelayS"]),
                          "rushS": round(r["rushDelayS"])}
        per_cam = {}
        for e in r.pop("_edges", []):
            if e in rush_info and rush.get(e):
                c = per_cam.setdefault(rush_info[e]["cam"]["cameraId"], dict(rush_info[e], sec=0.0))
                c["sec"] += rush[e]
        for cid, c in per_cam.items():
            cam = c["cam"]
            off, at = trip._along(r["path"], cam["lat"], cam["lon"])
            f.append({"source": "otp", "kind_th": "สถิติรถช้าช่วงชั่วโมงนี้ (กล้อง OTP)", "emoji": "📷", "verified": True, "id": cid, "lat": cam["lat"], "lon": cam["lon"],
                      "title": f"{cam['name'][:50]}: เฉลี่ย {c['cur']:.0f} กม./ชม. เทียบระดับปกติของกล้อง {c['ref']:.0f} ({c['days']} วัน ก.ย. 2022)", "atM": round(at),
                      "offRouteM": round(off), "simFactor": round(c["ratio"], 2), "delayS": round(c["sec"])})
        f.sort(key=lambda x: x["atM"])
        total = r["delayS"] + r["manualDelayS"] + r["rushDelayS"]
        r["delayS"] = round(total)
        r["durationWithIncidentS"] = round(r["durationS"] + r["delayS"], 1)           # same rounded delay the user sees
        r["passesIncident"] = r["passesIncident"] or r["manualDelayS"] > 0
    rs.sort(key=lambda r: r["durationWithIncidentS"])
    free = next(r for r in rs if r["candidate"] == "free")
    best = rs[0]
    for i, r in enumerate(rs):
        r["label_th"] = ("เส้นทางแนะนำ" if i == 0 else f"เส้นทางทางเลือก {i}") + (" (คิดปัจจัยสดแล้ว)" if any(x["delayS"] for x in rs) else "")
        r["kind"] = "fastest" if i == 0 else "alternative"
    if best is free:
        why = "เส้นทางเร็วสุดตามความเร็วจำกัด ยังเป็นเส้นทางที่ดีที่สุดเมื่อคิดปัจจัยสดทั้งหมด" if any(x["delayS"] for x in rs) else "ไม่พบปัจจัยสดบนเส้นทางที่กระทบเวลา จึงใช้เส้นทางเร็วสุดตามความเร็วจำกัด"
    else:
        saved = free["durationWithIncidentS"] - best["durationWithIncidentS"]
        why = f"แนะนำเส้นทางนี้เพราะเมื่อคิดปัจจัยสดแล้วเร็วกว่าเส้นทางเร็วสุดตามความเร็วจำกัด ประมาณ {round(saved / 60, 1)} นาที (ค่าประมาณหยาบ)"
    notes = ["เวลาพื้นฐานจากความเร็วจำกัดของถนน (บางช่วงเป็นค่าสมมติของ OSM) · เวลาที่เพิ่มจากเหตุสด รายงานผู้ใช้ที่ยืนยันแล้ว และสภาพอากาศ เป็นค่าประมาณหยาบด้วยสมมติฐานที่ปรับเทียบไม่ได้",
             f"สถิติกล้อง OTP: ใช้ความเร็วเฉลี่ยของชั่วโมง {hour}:00 วัน{'ทำงาน' if date_type == 'working' else 'หยุด'} (ข้อมูลรวม 5–11 ก.ย. 2022 ไม่ใช่ปัจจุบัน; วันหยุดนักขัตฤกษ์นับเป็นวันหยุดตามปฏิทินของระบบ แต่สถิติ OTP แยกแค่วันธรรมดา/เสาร์-อาทิตย์) เทียบระดับปกติของกล้องตัวนั้นเอง (เปอร์เซ็นไทล์ที่ 85) ใช้กับถนนที่กล้องอยู่และถนนชื่อเดียวกันในรัศมี {int(RUSH_REACH_M)} ม. · ไม่ทราบทิศ/เลนของกล้อง จึงสมมติว่าตรงกัน · มีเฉพาะถนนที่มีกล้อง",
             "ไม่ได้นำมาคิด: ข้อมูลจาก TomTom (เงื่อนไขสิทธิ์ใช้งานให้แสดงอย่างเดียว), ด่านตรวจ/ทางปิดที่ไม่มีในฟีด, สัญญาณไฟ"] + rush_notes + out["notes"][2:]
    try:
        from . import calibrate
        calibrate.annotate(rs, hour, date_type)
    except Exception:                                  # the correction is an optional extra: it must never break route planning
        pass
    return {"routes": rs, "notes": notes, "recommendation_th": why, "attribution": out["attribution"]}


def _weather(rts, depart_ts=None):
    from . import weather
    return weather.along(rts, depart_ts)
