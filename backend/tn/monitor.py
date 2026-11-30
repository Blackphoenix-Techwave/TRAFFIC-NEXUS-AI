"""HD6: watch corridors with active trips, let the AI decide again when things change, suggest new routes.

Every INTERVAL_S, for each corridor that still has active trips:
- re-decide when: no policy (after resume), policy expired, evidence fingerprint changed, or our load changed by
  more than max(5, 50 %) since the decision;
- at most one decision per corridor every MIN_GAP_S; after a failed decision wait FAIL_BACKOFF_S
  (the model budget in the allocator is a second guard), so a dead AI does not burn the per-minute cap;
- after a new policy, user trips whose route now has appliedShare 0 get a suggestion
  {policyId, route, reasonTh, savedS, createdAt}. savedS may be negative or null. Nothing changes until the user accepts.

Accepting checks that the suggestion's policy is still the corridor's current valid policy, otherwise STALE.
SIMULATED trips never get suggestions (nobody would accept them), so their counts drift from the target after a
re-decision; the operator page says so.
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timezone
from typing import Callable

from .allocator import AIPlanner, Corridor, public_route
from .jobs import Job, JobError
from .trips import Trip

log = logging.getLogger("tn.monitor")

INTERVAL_S = 15
MIN_GAP_S = 30
FAIL_BACKOFF_S = 120
LOAD_MIN_CHANGE = 5
LOAD_RATIO = 0.5


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def _route_key(route: dict) -> tuple:
    return tuple(route.get("segmentIds") or ())


class Monitor:
    def __init__(self, planner: AIPlanner, *, interval_s: float = INTERVAL_S, min_gap_s: float = MIN_GAP_S,
                 fail_backoff_s: float = FAIL_BACKOFF_S, clock: Callable[[], float] | None = None):
        self.planner = planner
        self.interval_s = interval_s
        self.min_gap_s = min_gap_s
        self.fail_backoff_s = fail_backoff_s
        self.clock = clock or planner.clock
        self._last_try: dict[str, float] = {}
        self._failed: dict[str, bool] = {}
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        planner.trips.suggestion_valid = self._suggestion_valid

    # -- thread

    def start(self) -> "Monitor":
        if self._thread is None:
            self._thread = threading.Thread(target=self._loop, name="tn-monitor", daemon=True)
            self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.wait(self.interval_s):
            try:
                self.tick()
            except Exception:  # keep watching; never log trip data
                log.error("monitor tick failed")

    # -- one pass

    def tick(self) -> list[tuple[str, str]]:
        """Run one check. Returns [(corridorId, trigger)] for the corridors that were re-decided."""
        if not self.planner.enabled:
            return []
        active = self.planner.trips.active()
        self._adopt_orphans(active)
        by_corridor: dict[str, list[Trip]] = {}
        for t in active:
            cid = getattr(t, "corridor_id", None)
            if cid:
                by_corridor.setdefault(cid, []).append(t)
        done = []
        for cid, trips in by_corridor.items():
            c = self.planner.corridor(cid)
            if c is None or c.deciding:
                continue
            trigger = self._trigger(c)
            if not trigger or not self._may_try(c):
                continue
            self._last_try[c.id] = self.clock()
            old_policy = c.policy
            job = Job("monitor")
            try:
                self.planner.refresh(c.id, job, trigger=trigger)
                self._failed[c.id] = False
            except JobError as e:
                self._failed[c.id] = True
                log.info("re-decision for %s failed: %s", c.id, e.code)
                continue
            done.append((c.id, trigger))
            if c.policy and c.policy is not old_policy:
                self._suggest(c, trips)
        return done

    def _adopt_orphans(self, active: list[Trip]) -> None:
        """Trips made while distribution was stopped have no corridor; attach them so resume re-decides for them."""
        for t in active:
            if getattr(t, "corridor_id", None) is None and not t.distributed:
                t.corridor_id = self.planner._corridor(t.origin, t.destination).id

    def _may_try(self, c: Corridor) -> bool:
        now = self.clock()
        last = max(self._last_try.get(c.id, 0.0), c.last_decision or 0.0)
        gap = self.fail_backoff_s if self._failed.get(c.id) else self.min_gap_s
        return now - last >= gap

    def _trigger(self, c: Corridor) -> str | None:
        p = c.policy
        if p is None:
            return "resume"
        if self.clock() >= p["_validUntil"]:
            return "expired"
        ctx = self.planner.distributor.context
        if ctx is not None:
            try:
                fp = ctx.collect(p["candidates"]).get("fingerprint")
            except Exception:
                fp = None
            if fp is not None and fp != p.get("fingerprint"):
                return "evidence"
        before = sum(sum((r.get("activeTrips") or {}).values()) for r in p["candidates"])
        now = sum(sum(self.planner.load_fn(r.get("segmentIds") or []).values()) for r in p["candidates"])
        if abs(now - before) > max(LOAD_MIN_CHANGE, LOAD_RATIO * before):
            return "load"
        return None

    def _suggest(self, c: Corridor, trips: list[Trip]) -> None:
        p = c.policy
        rows = {_route_key(r): r for r in p["candidates"]}
        usable = [r for r in p["candidates"] if r["appliedShare"] > 0]
        if not usable:
            return
        best = min(usable, key=lambda r: r["estimatedS"])
        for t in trips:
            if t.source != "user" or t.status != "active":
                continue
            current = rows.get(_route_key(t.route))
            if current is not None and current["appliedShare"] > 0:
                continue  # still a good route under the new policy
            if current is None and t.distributed:
                continue  # cannot compare with a route that is not a candidate any more
            if _route_key(t.route) == _route_key(best):
                continue
            saved = current["estimatedS"] - best["estimatedS"] if current is not None else None
            reason = best.get("reasonTh") or p.get("summaryTh") or "AI ปรับการกระจายใหม่ตามข้อมูลล่าสุด"
            route = dict(c.routes.get(best["id"]) or public_route(best))  # same shape as trip.route
            self.planner.trips.set_suggestion(t.id, {
                "policyId": p["id"],
                "route": route,
                "reasonTh": reason,
                "savedS": saved,
                "createdAt": _iso(self.clock()),
            })

    def _suggestion_valid(self, trip: Trip, suggestion: dict) -> bool:
        cid = getattr(trip, "corridor_id", None)
        c = self.planner.corridor(cid) if cid else None
        if c is None:
            return False
        p = c.policy
        return bool(p) and p["id"] == suggestion.get("policyId") and self.planner._valid(p)
