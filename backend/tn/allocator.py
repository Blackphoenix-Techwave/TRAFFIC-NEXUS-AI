"""HD5: bounds, corridors, assignment by the AI's shares, load ledger, operator endpoints.

- apply_bounds: estimatedS = freeFlowS x delayFactor; > 1.25 x best -> 0; confirmed closed road -> 0;
  only unconfirmed reports cited -> delayFactor capped at 1.5; re-normalise to 100; every change is reported in Thai.
- Corridor: requests whose origin AND destination are both within CORRIDOR_RADIUS_M of an existing corridor share
  its policy. One decision per corridor at a time; other requests wait for the same result.
- Assignment: deficit round-robin against appliedShare.
- Ledger: active trips per road segment, split user / simulated, released on arrive / cancel / expire / reroute.
- Policy lives POLICY_TTL_S. Model calls: at most MODEL_PER_MINUTE, at most MODEL_CONCURRENCY at once.
- Stop: drops policies and pending suggestions; a decision finishing after stop is discarded.

Privacy: corridor anchors are kept in memory only and never logged or returned. GET /distribution returns
candidate routes (ends trimmed) and counts, never individual positions.
"""
from __future__ import annotations

import hmac
import logging
import math
import os
import secrets
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, ConfigDict

from .distribution import Decision, Distributor
from .jobs import Job, JobError, JobQueue, JobsBusy
from .trips import Trip, TripStore

log = logging.getLogger("tn.allocator")

POLICY_TTL_S = 300
CORRIDOR_RADIUS_M = 1500  # 150 m apart used to split corridors in the dry run; keep it wide
MODEL_PER_MINUTE = 10
MODEL_CONCURRENCY = int(os.environ.get("TN_AI_CONCURRENCY", "2") or 2)
BOUND_RATIO = 1.25
UNCONFIRMED_CAP = 1.5
WAIT_DECISION_S = 120
TRIM_ENDS_M = 250
CLOSED_LABELS = {"ROAD_CLOSED", "CLOSED"}


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


# ---------------------------------------------------------------- bounds


def _largest_remainder(weights: dict[str, float]) -> dict[str, int]:
    total = sum(weights.values())
    if total <= 0:
        return {k: 0 for k in weights}
    raw = {k: v * 100 / total for k, v in weights.items()}
    out = {k: int(math.floor(v)) for k, v in raw.items()}
    rest = 100 - sum(out.values())
    for k in sorted(raw, key=lambda k: (raw[k] - out[k]), reverse=True)[:rest]:
        out[k] += 1
    return out


def closed_candidates(candidates: list[dict], context: dict) -> set[str]:
    """Candidates that pass a road closed by a confirmed incident (flag from BE4/BE6 or a labelled evidence)."""
    ev = {str(e.get("id")): e for e in context.get("evidence") or []}
    per = context.get("perCandidate") or {}
    out = set()
    for c in candidates:
        if c.get("closed") or c.get("closedSegmentIds"):  # BE4 marks routes through confirmed closures
            out.add(c["id"])
            continue
        for eid in per.get(c["id"]) or []:
            e = ev.get(str(eid))
            if e and not e.get("unconfirmed") and CLOSED_LABELS & set(e.get("labels") or []):
                out.add(c["id"])
    return out


def apply_bounds(candidates: list[dict], decision: list[dict], context: dict) -> tuple[list[dict], list[str]]:
    """Return candidates with delayFactor, estimatedS, share (AI) and appliedShare, plus Thai adjustments."""
    by_id = {d["id"]: d for d in decision}
    ev = {str(e.get("id")): e for e in context.get("evidence") or []}
    closed = closed_candidates(candidates, context)
    notes: list[str] = []
    rows = []
    for c in candidates:
        d = by_id[c["id"]]
        factor = float(d["delayFactor"])
        cited = [ev[x] for x in d.get("evidenceIds") or [] if x in ev]
        if factor > UNCONFIRMED_CAP and cited and all(e.get("unconfirmed") for e in cited):
            notes.append(f"{c['id']}: หลักฐานที่อ้างเป็นรายงานที่ยังไม่ยืนยันทั้งหมด จึงลดตัวคูณจาก {factor:.2f} เป็น {UNCONFIRMED_CAP}")
            factor = UNCONFIRMED_CAP
        rows.append({**c, "delayFactor": round(factor, 2), "estimatedS": round(c["freeFlowS"] * factor),
                     "share": int(d["share"]), "reasonTh": d.get("reasonTh"), "reasonHidden": bool(d.get("reasonHidden")),
                     "evidenceIds": list(d.get("evidenceIds") or [])})
    usable = [r for r in rows if r["id"] not in closed]
    for r in rows:
        if r["id"] in closed and r["share"] > 0:
            notes.append(f"{r['id']}: ผ่านถนนที่ปิดจากเหตุที่ยืนยันแล้ว จึงไม่จัดผู้ใช้เข้าเส้นนี้ (เดิม {r['share']}%)")
    if not usable:
        notes.append("ทุกเส้นผ่านถนนที่ปิด จึงให้เส้นที่เวลาประมาณน้อยที่สุด")
        usable = [min(rows, key=lambda r: r["estimatedS"])]
        closed = closed - {usable[0]["id"]}
    best = min(r["estimatedS"] for r in usable)
    allowed = {}
    for r in usable:
        if r["estimatedS"] > BOUND_RATIO * best:
            if r["share"] > 0:
                notes.append(f"{r['id']}: เวลาประมาณช้ากว่าเส้นดีสุดเกิน 25% จึงไม่จัดผู้ใช้เข้าเส้นนี้ (เดิม {r['share']}%)")
        else:
            allowed[r["id"]] = r["share"]
    if sum(allowed.values()) <= 0:
        top = min((r for r in usable if r["id"] in allowed or r["estimatedS"] == best), key=lambda r: r["estimatedS"])
        notes.append(f"สัดส่วนทั้งหมดตกอยู่กับเส้นที่ถูกตัด จึงให้ {top['id']} ซึ่งเป็นเส้นดีที่สุดที่ใช้ได้ 100%")
        applied = {top["id"]: 100}
    else:
        applied = _largest_remainder(allowed)
        if any(applied[k] != allowed[k] for k in applied):
            notes.append("ปรับสัดส่วนของเส้นที่เหลือให้รวม 100%: " + ", ".join(f"{k} {v}%" for k, v in applied.items()))
    for r in rows:
        r["appliedShare"] = applied.get(r["id"], 0)
    return rows, notes


# ---------------------------------------------------------------- ledger


class Ledger:
    def __init__(self):
        self._lock = threading.Lock()
        self._by_seg: dict[Any, set[str]] = {}
        self._trips: dict[str, tuple[str, list]] = {}

    def register(self, trip_id: str, source: str, segment_ids: list) -> None:
        with self._lock:
            self._release(trip_id)
            self._trips[trip_id] = (source, list(segment_ids or []))
            for s in segment_ids or []:
                self._by_seg.setdefault(s, set()).add(trip_id)

    def release(self, trip_id: str) -> None:
        with self._lock:
            self._release(trip_id)

    def _release(self, trip_id: str) -> None:
        old = self._trips.pop(trip_id, None)
        if old:
            for s in old[1]:
                ids = self._by_seg.get(s)
                if ids:
                    ids.discard(trip_id)
                    if not ids:
                        del self._by_seg[s]

    def load(self, segment_ids) -> dict:
        """load_fn for BE6: active trips touching any of these segments."""
        with self._lock:
            ids: set[str] = set()
            for s in segment_ids or []:
                ids |= self._by_seg.get(s, set())
            out = {"user": 0, "simulated": 0}
            for t in ids:
                out[self._trips[t][0]] += 1
            return out


# ---------------------------------------------------------------- corridors


class Corridor:
    def __init__(self, frm, to):
        self.id = "c-" + secrets.token_hex(4)
        self._from, self._to = frm, to
        self.cond = threading.Condition()
        self.deciding = False
        self.waiting = 0
        self.policy: dict | None = None
        self.routes: dict[str, dict] = {}
        self.assigned: dict[str, dict[str, int]] = {}  # candidate -> {"user", "simulated"} assigned under policy
        self.last_decision: float | None = None
        self.last_error: dict | None = None

    def matches(self, frm, to, radius_m: float) -> bool:
        return haversine_m(self._from, frm) <= radius_m and haversine_m(self._to, to) <= radius_m


class ModelBudget:
    def __init__(self, per_minute: int, concurrency: int):
        self.per_minute = per_minute
        self.sem = threading.BoundedSemaphore(max(1, concurrency))
        self._hits: deque = deque()
        self._lock = threading.Lock()

    def take(self) -> bool:
        now = time.monotonic()
        with self._lock:
            while self._hits and now - self._hits[0] > 60:
                self._hits.popleft()
            if len(self._hits) >= self.per_minute:
                return False
            self._hits.append(now)
            return True


ROUTING_ERRORS = {"BAD_POINT": "BAD_REQUEST", "UNKNOWN_SEGMENT": "INTERNAL"}


def find_routes(city: Any, frm, to, k: int, closures: list | None = None) -> list[dict]:
    """City.alternatives with BE4's ModelError turned into a JobError the web can show (Thai message kept)."""
    from .schema import ModelError

    try:
        routes = city.alternatives(frm, to, k=k, incidents=closures or None)
    except ModelError as e:
        if e.code == "UNKNOWN_SEGMENT" and closures:  # a closure the graph no longer knows: route without it
            return find_routes(city, frm, to, k, None)
        raise JobError(ROUTING_ERRORS.get(e.code, e.code), e.message or "หาเส้นทางไม่สำเร็จ") from None
    if not routes:
        raise JobError("NO_ROUTE", "หาเส้นทางระหว่างสองจุดนี้ไม่พบ")
    return routes


def public_route(route: dict) -> dict:
    return {k: v for k, v in route.items() if k != "segmentIds"}


def trim_line(coords: list, metres: float = TRIM_ENDS_M) -> list:
    """Cut `metres` from both ends so the operator map does not point at where people start or end."""
    if len(coords) < 2:
        return coords

    def cut(pts):
        acc = 0.0
        for i in range(1, len(pts)):
            seg = haversine_m(pts[i - 1], pts[i])
            if acc + seg >= metres:
                f = (metres - acc) / seg if seg else 0
                p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]
                return [p] + pts[i:]
            acc += seg
        return []

    head = cut(list(coords))
    both = list(reversed(cut(list(reversed(head))))) if head else []
    return both if len(both) >= 2 else []


# ---------------------------------------------------------------- planner


class AIPlanner:
    """Planner for tn.api: AI shares decide the assignment directly (no approval step)."""

    def __init__(self, city: Any, trips: TripStore, distributor: Distributor, *, clock: Callable[[], float] = time.time,
                 radius_m: float = CORRIDOR_RADIUS_M, policy_ttl_s: float = POLICY_TTL_S,
                 budget: ModelBudget | None = None, closures_fn: Callable[[], list] | None = None):
        self.city = city
        self.closures_fn = closures_fn  # BE5 IncidentStore.routing: segment ids closed by confirmed iTIC incidents
        self.trips = trips
        self.distributor = distributor
        self.clock = clock
        self.radius_m = radius_m
        self.policy_ttl_s = policy_ttl_s
        self.budget = budget or ModelBudget(MODEL_PER_MINUTE, MODEL_CONCURRENCY)
        self.enabled = True
        self.ledger = Ledger()
        self._corridors: list[Corridor] = []
        self._policies: dict[str, dict] = {}
        self._lock = threading.Lock()
        self._generation = 0
        self.model_calls = 0
        trips.on_end(self._on_trip_end)

    # -- Planner protocol (tn.api)

    def assign_now(self, frm, to, source) -> Trip | None:
        if not self.enabled:
            return None
        c = self._corridor(frm, to)
        with c.cond:
            if self._valid(c.policy):
                return self._assign(c, frm, to, source)
        return None

    def decide(self, frm, to, source, job: Job) -> Trip:
        return self.request(frm, to, source, job)

    def policy(self, policy_id: str | None) -> dict | None:
        if not policy_id:
            return None
        with self._lock:
            p = self._policies.get(policy_id)
        return _public_policy(p) if p else None

    def on_reroute(self, trip: Trip) -> None:
        self.ledger.register(trip.id, trip.source, trip.route.get("segmentIds") or [])

    def load_fn(self, segment_ids) -> dict:
        return self.ledger.load(segment_ids)

    # -- core

    def request(self, frm, to, source: str, job: Job | None = None, trigger: str = "new") -> Trip:
        step = (lambda s, st, n=None: job.step(s, st, n)) if job else (lambda s, st, n=None: None)
        if self.city is None:
            raise JobError("CITY_UNAVAILABLE", "ยังไม่มีข้อมูลแผนที่ถนน จึงหาเส้นทางไม่ได้")
        if not self.enabled:
            return self._fastest(frm, to, source, job, "เจ้าหน้าที่หยุดการกระจายโดย AI ไว้ จึงให้เส้นที่เร็วที่สุดตามแบบจำลอง")
        c = self._corridor(frm, to)
        fallback = None
        with c.cond:
            while True:
                if self._valid(c.policy):
                    if job:
                        job.mode = "policy"
                        job.policy_id = c.policy["id"]
                    return self._assign(c, frm, to, source)
                if not c.deciding:
                    c.deciding = True  # this request decides for the whole corridor
                    break
                c.waiting += 1  # another request is deciding: wait for the same result
                try:
                    woke = c.cond.wait(WAIT_DECISION_S)
                finally:
                    c.waiting -= 1
                if not woke:
                    fallback = "AI ตัดสินช้าเกินไป จึงให้เส้นที่เร็วที่สุดตามแบบจำลอง"
                    break
                if not c.deciding and not self._valid(c.policy):
                    fallback = (c.last_error or {}).get("message") or "AI ใช้ไม่ได้"
                    break
        if fallback:
            return self._fastest(frm, to, source, job, fallback)
        error = None
        try:
            error = self._decide_corridor(c, frm, to, step, trigger)
        finally:
            with c.cond:
                c.deciding = False
                c.last_error = error
                c.cond.notify_all()
        with c.cond:
            if self._valid(c.policy):
                if job:
                    job.mode = "ai"
                    job.policy_id = c.policy["id"]
                trip = self._assign(c, frm, to, source)
                step("assign", "done")
                return trip
        return self._fastest(frm, to, source, job, (error or {}).get("message") or "AI ใช้ไม่ได้")

    def refresh(self, corridor_id: str, job: Job, trigger: str = "operator") -> None:
        c = self.corridor(corridor_id)
        if c is None:
            raise JobError("NOT_FOUND", "ไม่พบช่วงเส้นทางนี้")
        with c.cond:
            if c.deciding:
                raise JobError("RATE_LIMITED", "AI กำลังตัดสินช่วงเส้นทางนี้อยู่")
            c.deciding = True
        error = None
        try:
            error = self._decide_corridor(c, c._from, c._to, job.step, trigger)
        finally:
            with c.cond:
                c.deciding = False
                c.last_error = error
                c.cond.notify_all()
        if error:
            raise JobError(error["code"], error["message"])
        job.mode = "ai"
        job.policy_id = c.policy["id"] if c.policy else None

    def _decide_corridor(self, c: Corridor, frm, to, step, trigger: str) -> dict | None:
        """Ask the AI for this corridor. Returns an error dict, or None when a policy was set."""
        generation = self._generation
        try:
            routes = find_routes(self.city, frm, to, 4, self._closures())
        except JobError as e:
            return {"code": e.code, "message": e.message}
        candidates = []
        for r in routes:
            cand = dict(r)
            cand["activeTrips"] = self.ledger.load(r.get("segmentIds") or [])
            candidates.append(cand)
        if not self.budget.take():
            step("ai", "failed", "เรียก AI ครบเพดานต่อนาทีแล้ว")
            return {"code": "RATE_LIMITED", "message": "เรียก AI ถี่เกินเพดาน จึงให้เส้นที่เร็วที่สุดชั่วคราว"}
        with self.budget.sem:
            self.model_calls += 1
            decision: Decision = self.distributor.decide(candidates, drivers_waiting=c.waiting + 1, step=step)
        c.last_decision = self.clock()
        if not decision.ok:
            return decision.error
        step("bounds", "running")
        rows, notes = apply_bounds(candidates, decision.candidates, decision.context)
        step("bounds", "done", "; ".join(notes) if notes else None)
        if generation != self._generation or not self.enabled:
            return {"code": "STOPPED", "message": "เจ้าหน้าที่หยุดการกระจายระหว่างที่ AI ตัดสิน จึงไม่ใช้ผลนี้"}
        now = self.clock()
        policy = {
            "id": "p-" + secrets.token_hex(5),
            "corridorId": c.id,
            "createdAt": _iso(now),
            "validUntil": _iso(now + self.policy_ttl_s),
            "_validUntil": now + self.policy_ttl_s,
            "by": "ai",
            "candidates": rows,
            "summaryTh": decision.summary_th,
            "summaryHidden": decision.summary_hidden,
            "adjustments": notes,
            "evidence": list(decision.context.get("evidence") or []),
            "sources": list(decision.context.get("sources") or []),
            "fingerprint": decision.context.get("fingerprint"),
            "trigger": trigger,
        }
        with c.cond:
            c.policy = policy
            c.routes = {r["id"]: r for r in routes}
            c.assigned = {r["id"]: {"user": 0, "simulated": 0} for r in routes}
        with self._lock:
            self._policies[policy["id"]] = policy
            if len(self._policies) > 500:
                for pid in list(self._policies)[:100]:
                    del self._policies[pid]
        return None

    def _assign(self, c: Corridor, frm, to, source) -> Trip:
        """Deficit round-robin. Caller holds c.cond."""
        p = c.policy
        n = sum(sum(v.values()) for v in c.assigned.values())

        def deficit(r):
            got = sum(c.assigned[r["id"]].values())
            return r["appliedShare"] / 100 * (n + 1) - got

        pick = max((r for r in p["candidates"] if r["appliedShare"] > 0), key=deficit)
        route = c.routes[pick["id"]]
        reason = pick.get("reasonTh") or ("AI ให้เหตุผลที่มีตัวเลขไม่ตรงกับหลักฐาน จึงซ่อนไว้" if pick.get("reasonHidden")
                                          else "AI จัดเส้นนี้ตามสัดส่วนการกระจาย")
        labels = ["GENERIC_ASSUMPTION"]
        trip = self.trips.create(source=source, route=route, distributed=True, policy_id=p["id"], reason_th=reason,
                                 labels=labels, frm=frm, to=to)
        trip.corridor_id = c.id
        c.assigned[pick["id"]][source] += 1
        self.ledger.register(trip.id, source, route.get("segmentIds") or [])
        return trip

    def _fastest(self, frm, to, source, job, reason: str) -> Trip:
        if job:
            job.mode = "fastest"
            job.step("assign", "running")
        routes = find_routes(self.city, frm, to, 1, self._closures())
        trip = self.trips.create(source=source, route=routes[0], distributed=False, policy_id=None,
                                 reason_th=f"ไม่ได้กระจาย: {reason}", labels=["GENERIC_ASSUMPTION"], frm=frm, to=to)
        trip.corridor_id = None
        self.ledger.register(trip.id, source, routes[0].get("segmentIds") or [])
        if job:
            job.step("assign", "done")
        return trip

    def _closures(self) -> list:
        if self.closures_fn is None:
            return []
        try:
            return list(self.closures_fn() or [])
        except Exception:  # closures are a hint for routing; never block a trip on them
            return []

    def _corridor(self, frm, to) -> Corridor:
        with self._lock:
            for c in self._corridors:
                if c.matches(frm, to, self.radius_m):
                    return c
            c = Corridor(frm, to)
            self._corridors.append(c)
            return c

    def corridor(self, corridor_id: str) -> Corridor | None:
        with self._lock:
            return next((c for c in self._corridors if c.id == corridor_id), None)

    def corridors(self) -> list[Corridor]:
        with self._lock:
            return list(self._corridors)

    def _valid(self, policy: dict | None) -> bool:
        return bool(policy) and self.enabled and self.clock() < policy["_validUntil"]

    def _on_trip_end(self, trip) -> None:
        # arrive / cancel / expire / reroute (old route); on reroute, on_reroute registers the new route
        self.ledger.release(trip.id)

    # -- operator

    def set_enabled(self, enabled: bool) -> None:
        with self._lock:
            self._generation += 1
            self.enabled = enabled
            corridors = list(self._corridors)
        if not enabled:
            for c in corridors:
                with c.cond:
                    c.policy = None
                    c.cond.notify_all()
            for t in self.trips.active():
                self.trips.set_suggestion(t.id, None)

    def view(self) -> dict:
        now = self.clock()
        out = []
        for c in self.corridors():
            active = [t for t in self.trips.active() if getattr(t, "corridor_id", None) == c.id]
            if not active and not c.policy:
                continue
            with c.cond:
                p = c.policy
                cands = []
                for r in (p["candidates"] if p else []):
                    on_route = [t for t in active if t.route.get("id") == r["id"]]
                    geom = r.get("geometry") or {}
                    cands.append({
                        "id": r["id"], "share": r["share"], "appliedShare": r["appliedShare"],
                        "delayFactor": r["delayFactor"], "estimatedS": r["estimatedS"],
                        "reasonTh": r.get("reasonTh"), "reasonHidden": r.get("reasonHidden", False),
                        "roadNames": r.get("roadNames"), "distanceM": r.get("distanceM"), "freeFlowS": r.get("freeFlowS"),
                        "evidenceIds": r.get("evidenceIds"),
                        "assigned": dict(c.assigned.get(r["id"], {"user": 0, "simulated": 0})),
                        "active": {"user": sum(t.source == "user" for t in on_route),
                                   "simulated": sum(t.source == "simulated" for t in on_route)},
                        "geometry": {"type": "LineString", "coordinates": trim_line(geom.get("coordinates") or [])},
                    })
                out.append({
                    "id": c.id,
                    "policyId": p["id"] if p else None,
                    "decidedAt": p["createdAt"] if p else None,
                    "validUntil": p["validUntil"] if p else None,
                    "expired": bool(p) and now >= p["_validUntil"],
                    "trigger": p["trigger"] if p else None,
                    "summaryTh": p["summaryTh"] if p else None,
                    "summaryHidden": p.get("summaryHidden", False) if p else False,
                    "adjustments": list(p["adjustments"]) if p else [],
                    "evidence": list(p["evidence"]) if p else [],
                    "sources": list(p["sources"]) if p else [],
                    "candidates": cands,
                    "activeTrips": {"user": sum(t.source == "user" for t in active),
                                    "simulated": sum(t.source == "simulated" for t in active)},
                    "lastError": c.last_error,
                    "deciding": c.deciding,
                })
        return {"enabled": self.enabled, "modelCalls": self.model_calls, "corridors": out,
                "noteTh": "ผลในแบบจำลองและในผู้ใช้ของเราเท่านั้น ทริปเดิมไม่เปลี่ยนเส้นจนกว่าผู้ใช้จะกดรับข้อเสนอ"}

    def routers(self, jobs: JobQueue) -> list[APIRouter]:
        from . import testload

        return [operator_router(self, jobs), testload.router(self, jobs)]


def _public_policy(p: dict) -> dict:
    out = {k: v for k, v in p.items() if not k.startswith("_") and k != "fingerprint"}
    out["candidates"] = [public_route(c) for c in p["candidates"]]
    return out


# ---------------------------------------------------------------- operator endpoints


def check_pin(pin: str | None) -> None:
    from .api import ApiError

    want = os.environ.get("TN_OPERATOR_PIN", "")
    if not want:
        return
    if not pin:
        raise ApiError("PIN_REQUIRED", "ต้องใส่ PIN ของเจ้าหน้าที่")
    if not hmac.compare_digest(pin.encode(), want.encode()):
        raise ApiError("PIN_INVALID", "PIN ไม่ถูกต้อง")


class EnabledBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


def operator_router(planner: AIPlanner, jobs: JobQueue) -> APIRouter:
    from .api import ApiError

    r = APIRouter()

    @r.get("/distribution")
    def distribution(x_operator_pin: str | None = Header(default=None)):
        check_pin(x_operator_pin)
        return planner.view()

    @r.post("/distribution/enabled")
    def set_enabled(body: EnabledBody, x_operator_pin: str | None = Header(default=None)):
        check_pin(x_operator_pin)
        planner.set_enabled(body.enabled)
        return {"enabled": planner.enabled}

    @r.post("/distribution/corridors/{corridor_id}/refresh")
    def refresh(corridor_id: str, x_operator_pin: str | None = Header(default=None)):
        check_pin(x_operator_pin)
        if not planner.enabled:
            raise ApiError("STALE", "การกระจายถูกหยุดอยู่ เปิดก่อนจึงให้ AI ตัดสินใหม่ได้")
        if planner.corridor(corridor_id) is None:
            raise ApiError("NOT_FOUND", "ไม่พบช่วงเส้นทางนี้")
        try:
            job = jobs.submit("refresh", lambda j: planner.refresh(corridor_id, j))
        except JobsBusy:
            raise ApiError("RATE_LIMITED", "ระบบมีงานค้างมาก กรุณาลองใหม่")
        return {"jobId": job.id}

    return r
