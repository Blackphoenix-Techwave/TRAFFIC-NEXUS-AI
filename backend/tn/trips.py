"""In-memory trips. No accounts, random ids, trips expire on their own.

Trip shape follows docs/contract/API.md:
    {id, source, status, distributed, policyId, route, reasonTh, labels, createdAt, expiresAt, suggestion}

Origin and destination are kept privately (HD5/HD6 need them for corridors and rerouting) and are never
returned to the client or written to the log.
"""
from __future__ import annotations

import secrets
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable

MIN_TTL_S = 5 * 60
MAX_TTL_S = 3 * 60 * 60
KEEP_ENDED_S = 10 * 60  # how long arrived/cancelled/expired trips stay readable

SOURCES = ("user", "simulated")
STATUSES = ("active", "arrived", "cancelled", "expired")


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def ttl_for(travel_s: float | None) -> float:
    """Expiry = travel time x 2, at least 5 minutes, at most 3 hours."""
    if not travel_s or travel_s <= 0:
        return MIN_TTL_S
    return float(min(MAX_TTL_S, max(MIN_TTL_S, 2 * travel_s)))


class TripError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Trip:
    def __init__(self, *, source: str, route: dict, distributed: bool, policy_id: str | None, reason_th: str,
                 labels: list[str], frm: tuple[float, float], to: tuple[float, float], now: float):
        if source not in SOURCES:
            raise ValueError("source")
        self.id = secrets.token_urlsafe(18)
        self.source = source
        self.status = "active"
        self.route = route
        self.distributed = distributed
        self.policy_id = policy_id
        self.reason_th = reason_th
        self.labels = list(labels)
        if source == "simulated" and "SIMULATED" not in self.labels:
            self.labels.append("SIMULATED")
        self.created = now
        self.expires = now + ttl_for(route.get("freeFlowS") if route else None)
        self.ended: float | None = None
        self.suggestion: dict | None = None
        # private: never serialised
        self._from = frm
        self._to = to

    @property
    def origin(self) -> tuple[float, float]:
        return self._from

    @property
    def destination(self) -> tuple[float, float]:
        return self._to

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "source": self.source,
            "status": self.status,
            "distributed": self.distributed,
            "policyId": self.policy_id,
            "route": self.route,
            "reasonTh": self.reason_th,
            "labels": list(self.labels),
            "createdAt": _iso(self.created),
            "expiresAt": _iso(self.expires),
            "suggestion": self.suggestion,
        }


EndListener = Callable[[Trip], None]
SuggestionCheck = Callable[[Trip, dict], bool]


class TripStore:
    """Thread-safe trip store.

    on_end listeners run when a trip stops being active (arrive, cancel, expire) so the load ledger (HD5) can
    release it. suggestion_valid (HD6) decides whether a suggestion's policy is still in force.
    """

    def __init__(self, clock: Callable[[], float] = time.time):
        self._trips: dict[str, Trip] = {}
        self._lock = threading.RLock()
        self._clock = clock
        self._on_end: list[EndListener] = []
        self.suggestion_valid: SuggestionCheck = lambda trip, s: True

    def on_end(self, fn: EndListener) -> None:
        self._on_end.append(fn)

    def create(self, **kwargs) -> Trip:
        trip = Trip(now=self._clock(), **kwargs)
        with self._lock:
            self._trips[trip.id] = trip
        return trip

    def get(self, trip_id: str) -> Trip:
        self.sweep()
        with self._lock:
            trip = self._trips.get(trip_id)
        if trip is None:
            raise TripError("NOT_FOUND", "ไม่พบการเดินทางนี้ หรือหมดอายุแล้ว")
        return trip

    def active(self, source: str | None = None) -> list[Trip]:
        self.sweep()
        with self._lock:
            return [t for t in self._trips.values() if t.status == "active" and (source is None or t.source == source)]

    def remove_simulated(self) -> int:
        trips = self.active("simulated")
        for t in trips:
            self._end(t, "cancelled")
        with self._lock:
            for t in trips:
                self._trips.pop(t.id, None)
        return len(trips)

    def arrive(self, trip_id: str) -> Trip:
        return self._end(self._require_active(trip_id), "arrived")

    def cancel(self, trip_id: str) -> Trip:
        return self._end(self._require_active(trip_id), "cancelled")

    def set_suggestion(self, trip_id: str, suggestion: dict | None) -> None:
        with self._lock:
            trip = self._trips.get(trip_id)
            if trip and trip.status == "active":
                trip.suggestion = suggestion

    def dismiss_suggestion(self, trip_id: str) -> Trip:
        trip = self._require_active(trip_id)
        with self._lock:
            trip.suggestion = None
        return trip

    def accept_suggestion(self, trip_id: str) -> Trip:
        trip = self._require_active(trip_id)
        with self._lock:
            s = trip.suggestion
            if not s:
                raise TripError("NOT_FOUND", "ไม่มีข้อเสนอเส้นทางใหม่สำหรับการเดินทางนี้")
            if not self.suggestion_valid(trip, s):
                trip.suggestion = None
                raise TripError("STALE", "ข้อเสนอนี้เก่าแล้ว สถานการณ์เปลี่ยนไป")
            old_route = trip.route
            trip.route = s["route"]
            trip.policy_id = s.get("policyId", trip.policy_id)
            trip.reason_th = s.get("reasonTh", trip.reason_th)
            trip.suggestion = None
        for fn in self._on_end:  # release the old route's load; the caller re-registers the new one
            fn(_Released(trip, old_route))
        return trip

    def sweep(self) -> None:
        now = self._clock()
        expired, gone = [], []
        with self._lock:
            for t in self._trips.values():
                if t.status == "active" and now >= t.expires:
                    expired.append(t)
                elif t.ended and now - t.ended > KEEP_ENDED_S:
                    gone.append(t.id)
            for tid in gone:
                del self._trips[tid]
        for t in expired:
            self._end(t, "expired")

    def _require_active(self, trip_id: str) -> Trip:
        trip = self.get(trip_id)
        if trip.status != "active":
            raise TripError("STALE", "การเดินทางนี้สิ้นสุดแล้ว")
        return trip

    def _end(self, trip: Trip, status: str) -> Trip:
        with self._lock:
            if trip.status != "active":
                return trip
            trip.status = status
            trip.ended = self._clock()
            trip.suggestion = None
        for fn in self._on_end:
            fn(trip)
        return trip


class _Released:
    """Passed to on_end listeners when a trip switches route: the old route is released, the trip stays active."""

    def __init__(self, trip: Trip, route: dict):
        self.id = trip.id
        self.source = trip.source
        self.status = "rerouted"
        self.route = route
