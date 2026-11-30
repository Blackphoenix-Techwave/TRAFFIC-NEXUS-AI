"""ที่เก็บเหตุในหน่วยความจำ: รายงานผู้ใช้ + เหตุ iTIC ที่ merged() รวมให้

Incident = {id, source: itic|user, status, kind, lonlat, textTh, observedAt, ageS,
            roadName, unconfirmed, labels, triage|null}
ชิ้น C (จับเหตุเข้าถนน) ยังไม่ทำ: roadName = None เสมอ และ routing() คืน [] ชั่วคราว
"""
from __future__ import annotations

import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

from tn.city.geo import in_service_area
from tn.schema import ModelError

TH = timezone(timedelta(hours=7))
USER_TTL_S = 3600            # A4: อายุรายงานผู้ใช้ 1 ชม. คงที่
ITIC_OLD_S = 7 * 86400       # A2: เหตุ iTIC เริ่มเกิน 7 วัน ยังอยู่ใน GET แต่ติดป้าย
TEXT_CAP = 300
MAX_USER = 1000
STATUSES = ("pending_triage", "triaged", "dismissed")
TYPES = ("accident", "roadclosed", "diversion", "flood", "construction", "brokendown",
         "checkpoint", "jam", "event", "warning", "information", "other")
_ICON_ALIAS = {"carbreakdown": "brokendown"}  # iTIC ใช้ทั้งสองคำ ให้ kind อยู่ในชุดเดียวกับ A10


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, TH).isoformat(timespec="seconds")


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def _clean_text(text) -> str:
    from tn.modules.ai import _clean
    return _clean(text, TEXT_CAP)


def _lonlat(lonlat):
    if not isinstance(lonlat, (list, tuple)) or len(lonlat) != 2 or not all(_num(x) for x in lonlat):
        raise ModelError("BAD_REQUEST", "lonlat ต้องเป็น [lon, lat]")
    lon, lat = float(lonlat[0]), float(lonlat[1])
    if not in_service_area(lon, lat):
        raise ModelError("OUT_OF_AREA", "จุดนี้อยู่นอกพื้นที่บริการกรุงเทพฯ")
    return [lon, lat]


def _int_in(v, lo, hi, name):
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
        raise ModelError("BAD_REQUEST", f"{name} ต้องเป็นจำนวนเต็ม {lo}–{hi}")
    return v


def _check_triage(t) -> dict:
    if not isinstance(t, dict):
        raise ModelError("BAD_REQUEST", "ผลคัดกรองต้องเป็นออบเจ็กต์")
    if not isinstance(t.get("relevant"), bool):
        raise ModelError("BAD_REQUEST", "relevant ต้องเป็น true/false")
    typ = t.get("type")
    if typ is not None and typ not in TYPES:
        raise ModelError("BAD_REQUEST", "type ไม่อยู่ในตาราง")
    conf = t.get("confidence")
    if not _num(conf) or not 0 <= conf <= 1:
        raise ModelError("BAD_REQUEST", "confidence ต้องอยู่ระหว่าง 0 ถึง 1")
    return {"relevant": t["relevant"], "type": typ,
            "lanesClosed": _int_in(t.get("lanesClosed"), 0, 6, "lanesClosed"),
            "durationMin": _int_in(t.get("durationMin"), 15, 240, "durationMin"),
            "severity": _int_in(t.get("severity"), 1, 3, "severity"),
            "confidence": float(conf),
            "reasonTh": _clean_text(t.get("reasonTh"))}


class IncidentStore:
    def __init__(self, *, city=None, clock=time.time):
        self._city = city  # ใช้ใน routing() (ชิ้น C) ไม่โหลดกราฟที่นี่
        self._clock = clock
        self._lock = threading.Lock()
        self._user: dict[str, dict] = {}
        self._last_itic: dict | None = None

    def _purge(self, now):
        for k in [k for k, v in self._user.items() if now - v["createdAt"] >= USER_TTL_S]:
            del self._user[k]

    @staticmethod
    def _user_view(r, now) -> dict:
        t = r["triage"]
        return {"id": r["id"], "source": "user", "status": r["status"],
                "kind": t["type"] if t else None, "lonlat": list(r["lonlat"]),
                "textTh": r["text"], "observedAt": _iso(r["createdAt"]),
                "ageS": max(0, int(now - r["createdAt"])), "roadName": None,
                "unconfirmed": True, "labels": ["รายงานผู้ใช้ ยังไม่ยืนยัน"],
                "triage": dict(t) if t else None}

    @staticmethod
    def _itic_view(e, now):
        try:
            lon, lat = float(e["lon"]), float(e["lat"])
            start = datetime.fromisoformat(str(e["startsAt"]))
            eid = e["id"]
        except (KeyError, TypeError, ValueError):
            return None
        if eid in (None, "") or not in_service_area(lon, lat):
            return None
        start_s = (start if start.tzinfo else start.replace(tzinfo=TH)).timestamp()
        age = max(0, int(now - start_s))
        icon = str(e.get("icon") or "")
        icon = _ICON_ALIAS.get(icon, icon)
        title = " ".join(str(e.get("title") or "").split())
        desc = " ".join(str(e.get("description") or "").split())
        text = _clean_text(" ".join(x for x in (title, desc) if x) or str(e.get("kind_th") or "")) 
        labels = ["iTIC"]
        if age > ITIC_OLD_S:
            labels.append(f"เริ่มเมื่อ {age // 86400} วันก่อน")
        if icon not in TYPES:
            labels.append("ชนิดเหตุนอกตาราง")
        return {"id": f"itic-{eid}", "source": "itic", "status": "pending_triage",
                "kind": icon or None, "lonlat": [lon, lat], "textTh": text,
                "observedAt": _iso(start_s), "ageS": age, "roadName": None,
                "unconfirmed": False, "labels": labels, "triage": None}

    @staticmethod
    def validate(lonlat, text):
        """ตรวจรายงานโดยไม่เก็บ คืน (lonlat, ข้อความที่ทำความสะอาดแล้ว) หรือโยน BAD_REQUEST / OUT_OF_AREA"""
        ll = _lonlat(lonlat)
        clean = _clean_text(text)
        if not clean:
            raise ModelError("BAD_REQUEST", "ต้องระบุข้อความรายงาน")
        return ll, clean

    def add(self, lonlat, text) -> dict:
        ll, clean = self.validate(lonlat, text)
        now = self._clock()
        with self._lock:
            self._purge(now)
            if len(self._user) >= MAX_USER:
                raise ModelError("RATE_LIMITED", "มีรายงานมากเกินไป ลองใหม่ภายหลัง")
            rid = f"u-{secrets.token_hex(4)}"
            while rid in self._user:
                rid = f"u-{secrets.token_hex(4)}"
            rec = {"id": rid, "lonlat": ll, "text": clean, "createdAt": now, "status": "pending_triage", "triage": None}
            self._user[rid] = rec
            return self._user_view(rec, now)

    def merged(self, itic) -> list:
        """itic = ผลของ live.fetch() รับค่าผิดรูปได้ เหตุ dismissed ยังอยู่ในผล ผู้ใช้ผลกรองเอง"""
        now = self._clock()
        events = itic.get("events") if isinstance(itic, dict) else None
        out = []
        for e in events if isinstance(events, list) else []:
            v = self._itic_view(e, now) if isinstance(e, dict) else None
            if v:
                out.append(v)
        with self._lock:
            self._last_itic = itic if isinstance(itic, dict) else None
            self._purge(now)
            out += [self._user_view(r, now) for r in self._user.values()]
        out.sort(key=lambda x: x["ageS"])
        return out

    def apply_triage(self, incident_id, triage) -> dict:
        t = _check_triage(triage)
        now = self._clock()
        with self._lock:
            self._purge(now)
            rec = self._user.get(incident_id)
            if rec is None:
                raise ModelError("NOT_FOUND", "ไม่พบเหตุที่ระบุ")
            rec["triage"] = t
            rec["status"] = "triaged" if t["relevant"] else "dismissed"
            return self._user_view(rec, now)

    def routing(self) -> list:
        """ชั่วคราวจนกว่าชิ้น C เสร็จ: คืน [] เสมอ = "ยังไม่ได้ตรวจ" ไม่ได้แปลว่าไม่มีถนนปิด (ตกลงกับ Head ข้อ 3 ก)"""
        return []
