"""แหล่ง ภาระจากผู้ใช้ของเรา (BE6 ชิ้น D): load_fn(segment_ids) -> {"user": n, "simulated": n} (HD5)
- เรียกต่อเส้นด้วย segmentIds ของเส้นนั้น แยกผู้ใช้จริงกับผู้ใช้จำลองในข้อความ
- ไม่มี load_fn (ในแอปที่ยังไม่มี HD5) = unavailable ไม่เติมเลข
- ภาระไม่เข้า fingerprint (service ข้ามชนิด load เอง)
"""
from __future__ import annotations
import time
from tn.context.common import unavailable
NAME = "load"
TIMEOUT_S = 1.0
def _count(v):
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else None
def make(load_fn=None, clock=None):
    now_fn = clock or time.time
    def fetch(candidates):
        if load_fn is None:
            return unavailable("ยังไม่มีข้อมูลภาระ (load_fn)")
        now = now_fn()
        items, tried, failed = [], 0, 0
        for c in candidates:
            segs = [str(s) for s in (c.get("segmentIds") or [])]
            if not segs:
                continue
            tried += 1
            try:
                r = load_fn(segs)
            except Exception:  # noqa: BLE001
                failed += 1
                continue
            u, s = (_count(r.get("user")), _count(r.get("simulated"))) if isinstance(r, dict) else (None, None)
            if u is None or s is None:
                failed += 1
                continue
            cid = str(c.get("id"))
            items.append({"key": f"{cid}|load", "kind": "load", "observedAt": now, "source": "บัญชีภาระของระบบ",
                          "textTh": f"ผู้ใช้จริงบนเส้นนี้ {u} คน ผู้ใช้จำลอง (SIMULATED) {s} คน",
                          "labels": ["SIMULATED"] if s else [], "candidateIds": [cid]})
        if not tried:
            return unavailable("ไม่มีเส้นที่มีรหัสช่วงถนน")
        if not items:
            return unavailable("load_fn ใช้ไม่ได้หรือตอบรูปผิด")
        note = f"ใช้ไม่ได้ {failed} จาก {tried} เส้น" if failed else ""
        return {"status": "ok", "note": note, "items": items}
    return fetch
