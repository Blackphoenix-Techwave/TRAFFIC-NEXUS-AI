"""HTTP ของ city (ไม่มี prefix: HD2 ใส่ /api ตอน include) ห้าม log body (มีพิกัดและข้อความ)"""
from __future__ import annotations

import importlib
import threading

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from tn.city import live
from tn.city.incidents import IncidentStore
from tn.schema import ModelError

router = APIRouter()

STATUS = {
    "BAD_POINT": 400, "BAD_REQUEST": 400, "OUT_OF_AREA": 400,
    "NO_ROAD_NEARBY": 404, "NO_ROUTE": 404, "UNKNOWN_SEGMENT": 404, "NOT_FOUND": 404,
    "STALE": 409, "RATE_LIMITED": 429, "PIN_REQUIRED": 401, "PIN_INVALID": 401,
    "AI_UNAVAILABLE": 503, "MAP_NOT_BUILT": 503, "INTERNAL": 500,
}
TRIAGE_TIMEOUT_S = 20  # A10


def error_response(code, message):
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=STATUS.get(code, 500))


def city_of(request: Request):
    """app.state.city ถ้าไม่มีใช้ get_city() (import ตอนเรียก เพราะโหลดกราฟ)"""
    city = getattr(request.app.state, "city", None)
    if city is not None:
        return city
    from tn.city import get_city
    return get_city()


_store_lock = threading.Lock()


def store_of(request: Request) -> IncidentStore:
    """app.state.store ถ้าไม่มีสร้างของจริงเอง ไม่โหลดกราฟ"""
    state = request.app.state
    with _store_lock:
        store = getattr(state, "store", None)
        if store is None:
            store = state.store = IncidentStore(city=getattr(state, "city", None))
    return store


def _triage_job(store: IncidentStore, model, incident_id: str, text: str) -> None:
    """คัดกรองเบื้องหลัง ไม่มี tn.triage หรือโมเดลล่ม = คง pending_triage"""
    try:
        triage = importlib.import_module("tn.triage")
        result = triage.classify(text, model, TRIAGE_TIMEOUT_S)
        if result is not None:
            store.apply_triage(incident_id, result)
    except Exception:  # noqa: BLE001  ไม่ log เพราะข้อความอาจมีข้อมูลผู้ใช้
        return


@router.get("/incidents")
async def get_incidents(request: Request):
    store = store_of(request)
    try:
        feed = await run_in_threadpool(live.fetch)
        items = await run_in_threadpool(store.merged, feed)  # หา roadName อาจแตะกราฟ ไม่บล็อก event loop
    except Exception:  # noqa: BLE001
        return error_response("INTERNAL", "ระบบขัดข้อง ลองใหม่อีกครั้ง")
    return {"incidents": items,
            "itic": {"status": feed.get("status"), "asOf": feed.get("asOf"), "stale": bool(feed.get("stale"))},
            "attribution": [feed.get("attribution")] if feed.get("attribution") else []}


@router.post("/incidents")
async def post_incident(request: Request, background: BackgroundTasks):
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        return error_response("BAD_REQUEST", "รูปแบบคำขอไม่ถูกต้อง")
    if not isinstance(body, dict):
        return error_response("BAD_REQUEST", "รูปแบบคำขอไม่ถูกต้อง")
    text = body.get("text")
    if not isinstance(text, str):
        return error_response("BAD_REQUEST", "ต้องระบุข้อความรายงาน")
    store = store_of(request)
    try:
        store.validate(body.get("lonlat"), text)  # ตรวจคำขอก่อน เพื่อให้ได้ BAD_REQUEST / OUT_OF_AREA แม้ AI ล่ม
    except ModelError as ex:
        return error_response(ex.code, ex.message)
    model = getattr(request.app.state, "model", None)
    if model is None:  # ตกลงกับ Head ข้อ 4 ข: ไม่มีโมเดล = ไม่รับรายงาน (ไม่เก็บค้าง pending)
        return error_response("AI_UNAVAILABLE", "ระบบ AI ยังไม่พร้อม ขณะนี้รับรายงานไม่ได้")
    try:
        incident = await run_in_threadpool(store.add, body.get("lonlat"), text)
    except ModelError as ex:
        return error_response(ex.code, ex.message)
    background.add_task(_triage_job, store, model, incident["id"], incident["textTh"])
    return {"incident": incident}


@router.post("/search")
async def post_search(request: Request):
    """ค้นหาสถานที่ ไม่ log body (ข้อความค้นหาอาจเป็นที่อยู่ผู้ใช้)"""
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        return error_response("BAD_REQUEST", "รูปแบบคำขอไม่ถูกต้อง")
    if not isinstance(body, dict) or not isinstance(body.get("q"), str):
        return error_response("BAD_REQUEST", "ต้องระบุคำค้นหา q")

    def work():
        return city_of(request).search(body["q"])
    try:
        places = await run_in_threadpool(work)  # get_city() ครั้งแรกโหลดกราฟ ไม่ควรบล็อก event loop
    except ModelError as ex:
        return error_response(ex.code, ex.message)
    except Exception:  # noqa: BLE001
        return error_response("INTERNAL", "ระบบขัดข้อง ลองใหม่อีกครั้ง")
    return {"places": places}
