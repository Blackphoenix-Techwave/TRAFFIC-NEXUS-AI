"""FastAPI app: /api endpoints from docs/contract/API.md.

create_app() takes its collaborators as parameters so tests can inject fakes:
    city     BE: City.alternatives(from_lonlat, to_lonlat, k, incidents) -> [Route]
    model    HD3: model(messages, timeout_s) -> str
    context  BE6: ContextService
    planner  HD4/HD5: decides policies and assigns routes (see Planner below)

Without a planner the API still works and is honest about it: trips get the fastest route with
distributed=false. Nothing here invents shares or AI output.

Privacy: coordinates only travel in POST bodies, are never logged, and are never echoed back in errors.
"""
from __future__ import annotations

import logging
import math
import os
import threading
import time
from collections import deque
from typing import Any, Protocol

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from .jobs import Job, JobError, JobQueue, JobsBusy
from .trips import Trip, TripError, TripStore

log = logging.getLogger("tn.api")

SERVICE_AREA = (100.32, 13.49, 100.94, 13.96)  # [minLon, minLat, maxLon, maxLat]
MAX_BODY_BYTES = 16 * 1024

ATTRIBUTION = [
    {"name": "OpenStreetMap contributors", "license": "ODbL", "url": "https://www.openstreetmap.org/copyright"},
    {"name": "OpenFreeMap / OpenMapTiles", "url": "https://openfreemap.org"},
    {"name": "iTIC", "license": "CC-BY 4.0"},
    {"name": "Open-Meteo", "license": "CC-BY 4.0", "url": "https://open-meteo.com/"},
]

ERROR_STATUS = {
    "BAD_REQUEST": 400,
    "OUT_OF_AREA": 400,
    "PIN_REQUIRED": 401,
    "PIN_INVALID": 401,
    "NOT_FOUND": 404,
    "METHOD_NOT_ALLOWED": 405,
    "STALE": 409,
    "PAYLOAD_TOO_LARGE": 413,
    "RATE_LIMITED": 429,
    "INTERNAL": 500,
    "AI_UNAVAILABLE": 503,
    "CITY_UNAVAILABLE": 503,
    "NO_ROUTE": 422,
}


class ApiError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def error_response(code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=ERROR_STATUS.get(code, 400))


# ---------------------------------------------------------------- input


def _lonlat(v: Any) -> tuple[float, float]:
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        raise ValueError("lonlat")
    lon, lat = (float(x) for x in v)
    if not (math.isfinite(lon) and math.isfinite(lat)) or not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError("lonlat")
    return lon, lat


class TripRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    from_: tuple[float, float] = Field(alias="from")
    to: tuple[float, float]

    @field_validator("from_", "to", mode="before")
    @classmethod
    def _check(cls, v: Any) -> tuple[float, float]:
        return _lonlat(v)


def in_area(p: tuple[float, float]) -> bool:
    lon, lat = p
    return SERVICE_AREA[0] <= lon <= SERVICE_AREA[2] and SERVICE_AREA[1] <= lat <= SERVICE_AREA[3]


# ---------------------------------------------------------------- planner


class Planner(Protocol):
    """What HD4/HD5 plug in. All methods receive coordinates; none may log them or pass them to the model."""

    enabled: bool

    def assign_now(self, frm: tuple[float, float], to: tuple[float, float], source: str) -> Trip | None:
        """Return a trip at once if a valid corridor policy exists, else None (the API then starts a job)."""

    def decide(self, frm: tuple[float, float], to: tuple[float, float], source: str, job: Job) -> Trip:
        """Run in a job: collect context, ask the AI, apply bounds, assign. Update job.trace as it goes."""

    def policy(self, policy_id: str | None) -> dict | None:
        """Public Policy dict for GET /trips/{id}."""


class FastestPlanner:
    """Used until the AI planner is plugged in: fastest candidate, distributed=false, says so."""

    enabled = False

    def __init__(self, city: Any, trips: TripStore):
        self.city = city
        self.trips = trips

    def assign_now(self, frm, to, source):
        return None

    def decide(self, frm, to, source, job):
        job.mode = "fastest"
        job.step("assign")
        if self.city is None:
            raise JobError("CITY_UNAVAILABLE", "ยังไม่มีข้อมูลแผนที่ถนน จึงหาเส้นทางไม่ได้")
        from .allocator import find_routes

        routes = find_routes(self.city, frm, to, 1)
        trip = self.trips.create(
            source=source, route=routes[0], distributed=False, policy_id=None,
            reason_th="ยังไม่ได้เปิดการกระจายโดย AI จึงให้เส้นที่เร็วที่สุดตามแบบจำลอง (ไม่รวมสภาพจราจรสด)",
            labels=["GENERIC_ASSUMPTION"], frm=frm, to=to,
        )
        job.step("assign", "done")
        return trip

    def policy(self, policy_id):
        return None


# ---------------------------------------------------------------- guards


class RateLimiter:
    """Sliding window per caller. Phones behind one proxy share a limit (see plan HD2)."""

    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self._hits: dict[str, deque] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits.setdefault(key, deque())
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= self.per_minute:
                return False
            q.append(now)
            if len(self._hits) > 10_000:  # forget idle callers
                for k in [k for k, v in self._hits.items() if not v]:
                    del self._hits[k]
            return True


class BodyLimit:
    """ASGI middleware: reject bodies over max_bytes, including chunked bodies without Content-Length."""

    def __init__(self, app, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        for name, value in scope.get("headers", []):
            if name == b"content-length":
                try:
                    too_big = int(value) > self.max_bytes
                except ValueError:
                    too_big = True
                if too_big:
                    return await self._reject(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > self.max_bytes:
                    raise _TooLarge()
            return msg

        try:
            await self.app(scope, limited, send)
        except _TooLarge:
            await self._reject(scope, receive, send)

    async def _reject(self, scope, receive, send):
        resp = error_response("PAYLOAD_TOO_LARGE", "ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป")
        await resp(scope, receive, send)


class _TooLarge(Exception):
    pass


def _client_key(request: Request) -> str:
    return request.client.host if request.client else "unknown"


# ---------------------------------------------------------------- app


def create_app(city: Any = None, model: Any = None, context: Any = None, planner: Planner | None = None, *,
               trips: TripStore | None = None, jobs: JobQueue | None = None,
               rate_per_minute: int = 240, trips_per_minute: int = 30) -> FastAPI:
    trips = trips or TripStore()
    jobs = jobs or JobQueue()
    planner = planner or FastestPlanner(city, trips)
    general = RateLimiter(rate_per_minute)
    trip_limit = RateLimiter(trips_per_minute)

    app = FastAPI(title="TRAFFIC NEXUS AI", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
    app.state.city = city
    app.state.model = model
    app.state.context = context
    app.state.planner = planner
    app.state.trips = trips
    app.state.jobs = jobs
    app.add_middleware(BodyLimit, max_bytes=MAX_BODY_BYTES)

    @app.middleware("http")
    async def rate_limit(request: Request, call_next):
        if request.url.path.startswith("/api") and not general.allow(_client_key(request)):
            return error_response("RATE_LIMITED", "เรียกถี่เกินไป กรุณารอสักครู่แล้วลองใหม่")
        return await call_next(request)

    @app.exception_handler(ApiError)
    async def _api_error(request: Request, e: ApiError):
        return error_response(e.code, e.message)

    @app.exception_handler(TripError)
    async def _trip_error(request: Request, e: TripError):
        return error_response(e.code, e.message)

    @app.exception_handler(RequestValidationError)
    async def _invalid(request: Request, e: RequestValidationError):
        # do not echo the input back: it may contain coordinates
        return error_response("BAD_REQUEST", "ข้อมูลที่ส่งมาไม่ถูกต้อง")

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, e: StarletteHTTPException):
        if e.status_code == 404:
            return error_response("NOT_FOUND", "ไม่พบสิ่งที่ร้องขอ")
        if e.status_code == 405:
            return error_response("METHOD_NOT_ALLOWED", "ไม่รองรับวิธีเรียกนี้")
        return JSONResponse({"error": {"code": "BAD_REQUEST", "message": "คำขอไม่ถูกต้อง"}}, status_code=e.status_code)

    @app.exception_handler(Exception)
    async def _internal(request: Request, e: Exception):
        log.error("unhandled %s on %s", type(e).__name__, request.scope.get("route").path
                  if request.scope.get("route") else "?")
        return error_response("INTERNAL", "เกิดข้อผิดพลาดภายในระบบ")

    api = APIRouter(prefix="/api")

    @api.get("/config")
    def config():
        base, name = os.environ.get("TN_AI_BASE_URL", ""), os.environ.get("TN_AI_MODEL", "")
        return {
            "ai": {"configured": bool(base and name), "model": name or None},
            "serviceArea": list(SERVICE_AREA),
            "attribution": ATTRIBUTION,
            "cityAvailable": city is not None,
            "distributionEnabled": bool(getattr(planner, "enabled", False)),
            "operatorPinRequired": bool(os.environ.get("TN_OPERATOR_PIN")),
        }

    @api.post("/trips")
    def create_trip(body: TripRequest, request: Request):
        frm, to = body.from_, body.to
        if not (in_area(frm) and in_area(to)):
            raise ApiError("OUT_OF_AREA", "ต้นทางหรือปลายทางอยู่นอกพื้นที่ให้บริการ (กรุงเทพฯ และปริมณฑลบางส่วน)")
        if not trip_limit.allow(_client_key(request)):
            raise ApiError("RATE_LIMITED", "ขอเส้นทางถี่เกินไป กรุณารอสักครู่แล้วลองใหม่")
        trip = planner.assign_now(frm, to, "user")
        if trip is not None:
            return {"trip": trip.to_dict()}

        def run(job: Job) -> None:
            t = planner.decide(frm, to, "user", job)
            job.trip_id = t.id
            job.policy_id = t.policy_id

        try:
            job = jobs.submit("decide", run)
        except JobsBusy:
            raise ApiError("RATE_LIMITED", "ระบบกำลังตัดสินเส้นทางให้ผู้อื่นอยู่มาก กรุณาลองใหม่อีกครั้ง")
        return {"jobId": job.id}

    @api.get("/trips/{trip_id}")
    def get_trip(trip_id: str):
        trip = trips.get(trip_id)
        return {"trip": trip.to_dict(), "policy": planner.policy(trip.policy_id)}

    @api.post("/trips/{trip_id}/accept-suggestion")
    def accept(trip_id: str):
        trip = trips.accept_suggestion(trip_id)
        hook = getattr(planner, "on_reroute", None)
        if hook:
            hook(trip)
        return {"trip": trip.to_dict()}

    @api.post("/trips/{trip_id}/dismiss-suggestion")
    def dismiss(trip_id: str):
        return {"trip": trips.dismiss_suggestion(trip_id).to_dict()}

    @api.post("/trips/{trip_id}/arrive")
    def arrive(trip_id: str):
        return {"trip": trips.arrive(trip_id).to_dict()}

    @api.post("/trips/{trip_id}/cancel")
    def cancel(trip_id: str):
        return {"trip": trips.cancel(trip_id).to_dict()}

    @api.get("/jobs/{job_id}")
    def get_job(job_id: str):
        job = jobs.get(job_id)
        if job is None:
            raise ApiError("NOT_FOUND", "ไม่พบงานนี้ หรือหมดอายุแล้ว")
        return job.to_dict()

    app.include_router(api)
    routers = getattr(planner, "routers", None)  # HD5: /distribution*, /testload
    if callable(routers):
        for r in routers(jobs):
            app.include_router(r, prefix="/api")
    _include_optional(app)
    return app


def _include_optional(app: FastAPI) -> None:
    """Mount routers owned by others when their files exist (BE: tn.city.routes, BE8: tn.triage)."""
    import importlib

    for name in ("tn.city.routes", "tn.triage"):
        try:
            mod = importlib.import_module(name)
        except ModuleNotFoundError as e:
            if e.name and name.startswith(e.name):
                continue
            raise
        router = getattr(mod, "router", None)
        if router is not None:
            app.include_router(router, prefix="/api")


def _load_city() -> Any:
    """BE2's road graph via tn.city.get_city(). Not built yet (MAP_NOT_BUILT) is not fatal: /config reports it."""
    try:
        from tn.city import get_city
    except ImportError:
        return None
    from .schema import ModelError

    try:
        return get_city()
    except ModelError as e:
        log.warning("road graph not loaded: %s (run tools/build_city.py)", e.code)
    except (OSError, ValueError) as e:
        log.warning("road graph not loaded: %s", type(e).__name__)
    return None


def default_app() -> FastAPI:
    """Entry point for uvicorn --factory: real collaborators from the environment."""
    logging.getLogger("uvicorn.access").disabled = True  # access log lines contain paths with trip ids
    try:
        from . import config  # HD3: loads backend/.env (shell wins)

        config.load()
    except ImportError:
        pass
    from .allocator import AIPlanner
    from .distribution import Distributor
    from .llm import LLMError, model_from_env

    try:
        model = model_from_env()
    except LLMError as e:
        log.warning("AI not usable: %s", e.code)
        model = None
    city = _load_city()
    store, itic_fn = _incident_sources(city)
    trips = TripStore()
    planner = AIPlanner(city, trips, Distributor(None, model),
                        closures_fn=store.routing if store is not None else None)
    planner.distributor.context = _load_context(city, store, itic_fn, planner.load_fn)
    from .monitor import Monitor  # HD6: re-decide and suggest

    Monitor(planner).start()
    app = create_app(city=city, model=model, context=planner.distributor.context, planner=planner, trips=trips)
    if store is not None:
        app.state.store = store  # the /incidents router and the AI see the same reports
    return app


def _incident_sources(city: Any) -> tuple[Any, Any]:
    """BE5: one IncidentStore shared by the router, the context and the router's closures; live iTIC feed."""
    try:
        from tn.city import live
        from tn.city.incidents import IncidentStore
    except ImportError:
        return None, None
    return IncidentStore(city=city), live.fetch


def _load_context(city: Any, store: Any, itic_fn: Any, load_fn: Any) -> Any:
    """BE6: ContextService(city, store, itic_fn, vision_fn, load_fn). Camera (BE7) is not wired yet."""
    try:
        from tn.context import ContextService
    except ImportError:
        log.warning("tn.context not available; AI runs without evidence")
        return None
    return ContextService(city, store, itic_fn, None, load_fn)
