"""แหล่ง อากาศ (BE6 ชิ้น C): weather.forecast([(lat, lon)], timeout=...)
- A10: สุ่มจุดต้น กลาง ปลายของแต่ละเส้น ดูพยากรณ์ล่วงหน้า 1 ชม. เลือกจุดที่แย่สุดต่อเส้น
- พิกัดที่ส่งให้ forecast เป็น (lat, lon) กลับด้านกับโปรเจกต์ · พิกัดไม่เข้าข้อความและไม่ log
- `slowdown` จาก assess ใช้เทียบหาจุดที่แย่สุดภายในเท่านั้น ห้ามส่งให้ AI (ไม่อยู่ในข้อความ ป้าย หรือ fact)
- ไม่มีข้อมูลของชั่วโมงนั้น = ไม่ออกหลักฐาน ไม่เดา
"""
from __future__ import annotations
import time
from tn.context.common import bucket, sample_ends_mid, unavailable
from tn.modules.weather import assess
NAME = "weather"
TIMEOUT_S = 4.0
CALL_TIMEOUT_S = 3.5       # ส่งให้ forecast ให้สั้นกว่า TIMEOUT_S
LEAD_S = 3600              # A10: ล่วงหน้า 1 ชม.
MAX_GAP_S = 2 * 3600       # ห่างจากชั่วโมงเป้าเกินนี้ถือว่าไม่มีข้อมูล
SOURCE = "Open-Meteo.com (CC-BY 4.0)"
def _default_forecast(points, timeout=CALL_TIMEOUT_S):
    from tn.modules.weather import forecast
    return forecast(points, timeout=timeout)
def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v
def _at_hour(h, target):
    """ค่าของชั่วโมงที่ใกล้เป้าที่สุดใน hourly dict หรือ None"""
    times = h.get("time") if isinstance(h, dict) else None
    if not isinstance(times, list) or not times:
        return None
    ks = [i for i, t in enumerate(times) if _num(t)]
    if not ks:
        return None
    k = min(ks, key=lambda i: abs(times[i] - target))
    if abs(times[k] - target) > MAX_GAP_S:
        return None
    def g(name):
        col = h.get(name)
        v = col[k] if isinstance(col, list) and k < len(col) else None
        return v if _num(v) else None
    vals = {"code": g("weather_code"), "precip": g("precipitation"), "vis": g("visibility"), "gust": g("wind_gusts_10m")}
    return vals if any(v is not None for v in vals.values()) else None
def _describe(v):
    label, _emoji, _loss = assess(v["code"], v["precip"], v["vis"], None)
    parts = []
    if v["precip"] is not None:
        parts.append(f"ฝน {v['precip']:g} มม./ชม.")
    if v["vis"] is not None:
        parts.append(f"ทัศนวิสัย {v['vis']:g} ม.")
    if v["gust"] is not None:
        parts.append(f"ลมกระโชก {v['gust']:g} กม./ชม.")
    text = "พยากรณ์อากาศบนเส้นทางอีกราว 1 ชม.: " + label + (" (" + ", ".join(parts) + ")" if parts else "")
    fact = "|".join(str(x) for x in (label, bucket(v["precip"], [0.1, 2.5, 7.6]),
                                     bucket(v["vis"], [500, 1000, 5000]), bucket(v["gust"], [40, 60, 80])))
    return text, fact
def make(weather_fn=None, clock=None):
    fn = weather_fn or _default_forecast
    now_fn = clock or time.time
    def fetch(candidates):
        pts, owner = [], []
        for i, c in enumerate(candidates):
            for lon, lat in sample_ends_mid(c):
                pts.append((lat, lon))  # forecast รับ (lat, lon)
                owner.append(i)
        if not pts:
            return unavailable("เส้นทางไม่มีรูปทรงให้สุ่มจุด")
        now = now_fn()
        fc = fn(pts, timeout=CALL_TIMEOUT_S)
        if not isinstance(fc, (list, tuple)) or len(fc) != len(pts):
            return unavailable("แหล่งอากาศตอบข้อมูลไม่ครบ")
        worst = {}  # index เส้น -> (loss, vals)
        for h, i in zip(fc, owner):
            v = _at_hour(h, now + LEAD_S)
            if v is None:
                continue
            loss = assess(v["code"], v["precip"], v["vis"], v["gust"])[2]  # ใช้จัดอันดับภายในเท่านั้น
            if i not in worst or loss > worst[i][0]:
                worst[i] = (loss, v)
        if not worst:
            return unavailable("พยากรณ์ไม่ครอบคลุมชั่วโมงที่ต้องการ")
        groups = {}
        for i, (_loss, v) in sorted(worst.items()):
            text, fact = _describe(v)
            g = groups.setdefault(fact, {"text": text, "ids": []})
            g["ids"].append(str(candidates[i].get("id")))
        items = [{"key": "wx|" + fact, "kind": "weather", "textTh": g["text"], "observedAt": now,
                  "source": SOURCE, "labels": ["พยากรณ์ ไม่ใช่ค่าสังเกต"], "candidateIds": g["ids"], "fact": fact}
                 for fact, g in groups.items()]
        return {"status": "ok", "note": "", "items": items}
    return fetch
