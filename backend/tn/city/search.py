"""BE3: ค้นหาสถานที่ภาษาไทย/อังกฤษ จากรายการ places (data/city/graph/places.json)

ไม่รองรับบ้านเลขที่ (ข้อจำกัดที่ยอมรับ) ค้นจากชื่อ ชื่ออังกฤษ และ aliases เท่านั้น"""
from __future__ import annotations

import unicodedata

from ..modules.maps import haversine_m

MAX_QUERY = 100  # ตัดคำค้นที่ยาวเกินนี้ (ตัวอักษรหลัง normalize)

# ลำดับชนิดเมื่อระดับการตรงเท่ากัน: สนามบิน, เขต, ย่าน, สถานที่, สถานี, แขวง, ถนน
# province ไม่มีในลำดับของการ์ด จัดไว้ถัดจากเขต (เป็นหน่วยปกครองใหญ่กว่า) ชนิดที่ไม่รู้จักอยู่ท้ายสุด
KIND_RANK = {
    "airport": 0,
    "district": 1,
    "province": 2,
    "area": 3,
    "poi": 4,
    "station": 5,
    "subdistrict": 6,
    "road": 7,
}
_UNKNOWN_RANK = len(KIND_RANK)

_EXACT, _PREFIX, _CONTAINS = 0, 1, 2


def normalize(text) -> str:
    """ไม่สนตัวพิมพ์และช่องว่างทุกชนิด"""
    if not isinstance(text, str):
        return ""
    t = unicodedata.normalize("NFKC", text).casefold()
    return "".join(t.split())


def _valid_point(p):
    if not isinstance(p, (list, tuple)) or len(p) != 2:
        return None
    try:
        lon, lat = float(p[0]), float(p[1])
    except (TypeError, ValueError):
        return None
    if lon != lon or lat != lat:  # NaN
        return None
    return lon, lat


class SearchIndex:
    def __init__(self, places):
        self._rows = []
        for p in places or []:
            if not isinstance(p, dict) or not p.get("id") or not p.get("name"):
                continue
            keys = []
            for raw in [p.get("name"), p.get("nameEn"), *(p.get("aliases") or [])]:
                k = normalize(raw)
                if k and k not in keys:
                    keys.append(k)
            if not keys:
                continue
            self._rows.append((keys, p))

    def __len__(self):
        return len(self._rows)

    def search(self, q, limit=8, near=None) -> list:
        """คืน [{id, name, nameEn, kind, lonlat}] ดีสุดก่อน

        เรียงตาม (ตรงทั้งคำ < ขึ้นต้น < มีคำ) แล้วตามชนิด เมื่อเท่ากันใช้ระยะจาก near
        (ถ้ามี) แล้วชื่อที่สั้นกว่า และ id เพื่อให้ผลคงที่"""
        key = normalize(q)[:MAX_QUERY]
        if not key:
            return []
        try:
            limit = max(1, int(limit))
        except (TypeError, ValueError):
            limit = 8
        ref = _valid_point(near)

        scored = []
        for keys, p in self._rows:
            tier = None
            best_len = 0
            for k in keys:
                if k == key:
                    t = _EXACT
                elif k.startswith(key):
                    t = _PREFIX
                elif key in k:
                    t = _CONTAINS
                else:
                    continue
                if tier is None or t < tier or (t == tier and len(k) < best_len):
                    tier, best_len = t, len(k)
            if tier is None:
                continue
            rank = KIND_RANK.get(p.get("kind"), _UNKNOWN_RANK)
            scored.append((tier, rank, p, best_len))

        if ref is not None:
            def dist(p):
                ll = _valid_point(p.get("lonlat"))
                return haversine_m(ref, ll) if ll else float("inf")
            scored.sort(key=lambda s: (s[0], s[1], dist(s[2]), s[3], s[2]["id"]))
        else:
            scored.sort(key=lambda s: (s[0], s[1], s[3], s[2]["id"]))

        return [
            {
                "id": p["id"],
                "name": p["name"],
                "nameEn": p.get("nameEn"),
                "kind": p.get("kind"),
                "lonlat": list(p["lonlat"]) if p.get("lonlat") else None,
            }
            for _, _, p, _ in scored[:limit]
        ]
