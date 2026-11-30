"""iTIC สด: ครอบ tn.modules.itic.events() ด้วย timeout ของเราเอง ล่มแล้วไม่โยนข้อผิดพลาด

ผลของ fetch(): {"status": "live"|"unavailable", "asOf", "stale": bool, "events": [...], "attribution"}
- events() รับ bbox กว้างไม่เกิน 0.5 องศา จึงเรียกแบบไม่ใส่ bbox แล้วกรองพื้นที่บริการเอง
- events() ถือ lock ระหว่างดึงและ timeout ในโมดูลปรับไม่ได้ จึงรันในเธรดแยกและรอเอง
- simFactor เป็นค่าสมมติ ไม่ใช่ข้อมูลจาก feed จึงไม่ส่งต่อ
"""
from __future__ import annotations

import threading
import time
from concurrent.futures import Future
from datetime import datetime, timedelta, timezone

from tn.city.geo import in_service_area

TH = timezone(timedelta(hours=7))
TIMEOUT_S = 8.0
MAX_EVENTS = 500
FALLBACK_ATTRIBUTION = "ที่มา: iTIC Foundation / Longdo Traffic (CC-BY 4.0) — https://iticfoundation.org/"
_STR_FIELDS = ("icon", "kind_th", "emoji", "title", "title_en", "description", "contributor")


def iso_th(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, TH).isoformat(timespec="seconds")


def _parse_time(s):
    try:
        d = datetime.fromisoformat(str(s))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=TH)


def _clean_event(e):
    """คืนเหตุที่ผ่านการตรวจรูปแบบ หรือ None ถ้าผิดรูป"""
    if not isinstance(e, dict) or e.get("id") in (None, ""):
        return None
    try:
        lat, lon = float(e["lat"]), float(e["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    if not in_service_area(lon, lat):
        return None
    st, sp = _parse_time(e.get("startsAt")), _parse_time(e.get("stopsAt"))
    if st is None or sp is None:
        return None
    sev = e.get("severity")
    out = {"id": str(e["id"]), "lat": lat, "lon": lon,
           "severity": sev if isinstance(sev, int) and not isinstance(sev, bool) else None,
           "startsAt": st.astimezone(TH).isoformat(timespec="seconds"),
           "stopsAt": sp.astimezone(TH).isoformat(timespec="seconds")}
    for k in _STR_FIELDS:
        out[k] = str(e.get(k) or "")
    return out


class LiveFeed:
    def __init__(self, events_fn=None, clock=time.time, timeout_s: float = TIMEOUT_S):
        self._events_fn = events_fn
        self._clock = clock
        self._timeout_s = timeout_s
        self._lock = threading.Lock()
        self._inflight: Future | None = None
        self._last: dict | None = None  # {"events", "fetchedAt", "attribution"}

    def _fn(self):
        if self._events_fn is not None:
            return self._events_fn
        from tn.modules import itic  # import ตอนเรียก เพื่อให้เทสฉีดของปลอมได้โดยไม่แตะ feed จริง
        return itic.events

    def _start(self) -> Future:
        fut: Future = Future()
        fn = self._fn()

        def work():
            try:
                fut.set_result(fn())
            except BaseException as ex:  # noqa: BLE001  ไม่ให้เธรดตายเงียบ
                fut.set_exception(ex)

        threading.Thread(target=work, daemon=True, name="itic-fetch").start()
        return fut

    def _pull(self):
        """คืน (raw, ok) ไม่โยนข้อผิดพลาด ถ้ามีการดึงค้างอยู่จะไม่เริ่มเธรดใหม่ซ้อน"""
        with self._lock:
            if self._inflight is None:
                self._inflight = self._start()
            fut = self._inflight
        try:
            raw = fut.result(timeout=self._timeout_s)
        except TimeoutError:
            return None, False  # ยังค้างอยู่ เก็บ future ไว้ให้รอบหน้าใช้ต่อ
        except Exception:  # noqa: BLE001
            raw = None
        with self._lock:
            if self._inflight is fut:
                self._inflight = None
        return (raw if isinstance(raw, dict) and isinstance(raw.get("events"), list) else None), raw is not None

    def fetch(self) -> dict:
        raw, _ = self._pull()
        now = self._clock()
        stale = False
        if raw is not None:
            fetched = raw.get("fetchedAt")
            fetched = float(fetched) if isinstance(fetched, (int, float)) and not isinstance(fetched, bool) and fetched > 0 else now
            cleaned = [c for c in (_clean_event(e) for e in raw["events"]) if c]
            self._last = {"events": cleaned, "fetchedAt": fetched, "attribution": str(raw.get("attribution") or FALLBACK_ATTRIBUTION)}
            stale = bool(raw.get("stale"))
        elif self._last is not None:
            stale = True  # ล่มหลังเคยดึงได้: ใช้ชุดเก่า
        else:
            return {"status": "unavailable", "asOf": None, "stale": False, "events": [], "attribution": FALLBACK_ATTRIBUTION}
        last = self._last
        events = [e for e in last["events"] if (_parse_time(e["stopsAt"]) or datetime.min.replace(tzinfo=TH)).timestamp() >= now]
        return {"status": "live", "asOf": iso_th(last["fetchedAt"]), "stale": stale,
                "events": events[:MAX_EVENTS], "attribution": last["attribution"]}


_default: LiveFeed | None = None
_default_lock = threading.Lock()


def fetch() -> dict:
    """itic_fn ของ BE6"""
    global _default
    with _default_lock:
        if _default is None:
            _default = LiveFeed()
    return _default.fetch()
