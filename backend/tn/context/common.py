"""ของใช้ร่วมของ ContextService: ชนิดหลักฐาน ตัวทำความสะอาดข้อความ ตัวจัดช่วงค่า และผล "unavailable"
ไม่ log และไม่ใส่พิกัดในข้อความใด ๆ
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

TH = timezone(timedelta(hours=7))

EVIDENCE_KINDS = ("incident", "weather", "event", "history", "camera", "report", "load")
SOURCE_STATUSES = ("ok", "unavailable", "stale", "none_nearby")
MAX_TEXT = 200

_URL = re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)
# ตัวเลขทศนิยมตั้งแต่ 3 หลัก (เช่น 13.7563) และคู่ที่คั่นด้วยจุลภาค เหมือนพิกัด
_COORD_PAIR = re.compile(r"-?\d{1,3}\.\d{3,}\s*[,;/]\s*-?\d{1,3}\.\d{3,}")
_COORD_NUM = re.compile(r"-?\d{1,3}\.\d{3,}")
_SPACES = re.compile(r"\s+")


def clean_text(s, limit: int = MAX_TEXT) -> str:
    """ตัดลิงก์และตัวเลขที่เหมือนพิกัด ย่อช่องว่าง ตัดความยาว"""
    s = _URL.sub("", str(s or ""))
    s = _COORD_PAIR.sub("", s)
    s = _COORD_NUM.sub("", s)
    s = _SPACES.sub(" ", s).strip()
    if len(s) > limit:
        s = s[: limit - 1].rstrip() + "…"
    return s


def bucket(value, edges):
    """จัดค่าตัวเลขเป็นช่วง คืนดัชนีช่วง (0..len(edges)) ใช้กับ fact ที่เข้า fingerprint
    ไม่มีค่า (None) คืน None"""
    if value is None:
        return None
    n = 0
    for e in edges:
        if value >= e:
            n += 1
    return n


def to_epoch(v):
    """รับ unix เวลา (int/float) หรือข้อความ ISO 8601 (ไม่ระบุโซนถือเป็น +07:00) คืน float หรือ None"""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        d = datetime.fromisoformat(str(v))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=TH)
    return d.timestamp()


def iso_th(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, TH).isoformat(timespec="seconds")


def unavailable(note: str) -> dict:
    """ผลของแหล่งที่ใช้ไม่ได้ ไม่มี items และไม่เติมค่าเอง"""
    return {"status": "unavailable", "note": note, "items": []}
