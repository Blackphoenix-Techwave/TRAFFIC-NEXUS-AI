"""ของใช้ร่วมของ ContextService: ชนิดหลักฐาน ตัวทำความสะอาดข้อความ ตัวจัดช่วงค่า และผล "unavailable"
ไม่ log และไม่ใส่พิกัดในข้อความใด ๆ
"""
from __future__ import annotations

import math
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
def _coords(candidate):
    """รายการ [lon, lat] ที่ใช้ได้จาก geometry ของเส้นทาง ข้ามจุดผิดรูป"""
    g = candidate.get("geometry") if isinstance(candidate, dict) else None
    raw = g.get("coordinates") if isinstance(g, dict) else None
    out = []
    for p in raw if isinstance(raw, (list, tuple)) else []:
        if (isinstance(p, (list, tuple)) and len(p) >= 2
                and all(isinstance(x, (int, float)) and not isinstance(x, bool) and x == x for x in p[:2])):
            out.append((float(p[0]), float(p[1])))
    return out
def sample_ends_mid(candidate):
    """จุดต้น กลาง (ตามระยะทาง) ปลาย ของเส้น เป็น [(lon, lat)] ไม่ซ้ำกัน (A10)"""
    pts = _coords(candidate)
    if len(pts) < 2:
        return pts[:1]
    cum = [0.0]
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        dx = (x2 - x1) * math.cos(math.radians((y1 + y2) / 2))
        cum.append(cum[-1] + math.hypot(dx, y2 - y1))
    half = cum[-1] / 2
    mid = next((i for i, c in enumerate(cum) if c >= half), len(pts) - 1)
    out = []
    for p in (pts[0], pts[mid], pts[-1]):
        if p not in out:
            out.append(p)
    return out
def bbox(candidate, margin_deg=0.0):
    """(min_lon, min_lat, max_lon, max_lat) ของเส้น ขยายด้วย margin หรือ None ถ้าไม่มี geometry"""
    pts = _coords(candidate)
    if not pts:
        return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs) - margin_deg, min(ys) - margin_deg, max(xs) + margin_deg, max(ys) + margin_deg)
