"""แหล่ง เหตุและรายงานผู้ใช้ (BE6 ชิ้น B): store.merged(itic_fn())
- เหตุผูกกับเส้นเมื่อช่วงถนนใกล้จุดเหตุ (city.segments_near ภายใน 30 ม.) ตรงกับ candidate["segmentIds"]
- ไม่ใส่เหตุ dismissed (B5 หน้าเว็บซ่อน, AI ไม่ควรเห็น) และเหตุ iTIC ที่เริ่มเกิน 7 วัน (A2)
- iTIC เป็น kind=incident ยืนยันแล้ว · รายงานผู้ใช้เป็น kind=report และ unconfirmed=true เสมอ
- iTIC ใช้ไม่ได้: ถ้าไม่มีอะไรเลยจะไม่บอกว่า "ไม่มีเหตุ" (รายงาน unavailable) เพราะยังไม่ได้ตรวจ
ไม่ใส่พิกัดในข้อความ ไม่ log
"""
from __future__ import annotations
from tn.city.incidents import ITIC_OLD_S
from tn.context.common import bbox, unavailable
NAME = "incident"
TIMEOUT_S = 2.0
NEAR_M = 30            # ตรงกับ A1: ช่วงถนนที่เหตุอยู่
BBOX_MARGIN_DEG = 0.001  # ~110 ม. กรองหยาบก่อนถามกราฟ
def _in_box(box, lonlat):
    return box is None or (box[0] <= lonlat[0] <= box[2] and box[1] <= lonlat[1] <= box[3])
def make(store=None, itic_fn=None, city=None):
    def fetch(candidates):
        if store is None or city is None:
            return unavailable("ไม่มีที่เก็บเหตุหรือกราฟเมือง")
        try:
            itic = itic_fn() if itic_fn is not None else {}
        except Exception:  # noqa: BLE001 ไม่เอาข้อความข้อผิดพลาดมาใส่ (อาจมีพิกัด)
            itic = {}
        itic = itic if isinstance(itic, dict) else {}
        itic_live = itic.get("status") == "live"
        itic_fresh = itic_live and not itic.get("stale")
        incidents = store.merged(itic)
        boxes = {str(c.get("id")): bbox(c, BBOX_MARGIN_DEG) for c in candidates}
        segs = {str(c.get("id")): set(map(str, c.get("segmentIds") or [])) for c in candidates}
        items = []
        for inc in incidents:
            if inc.get("status") == "dismissed":
                continue
            is_itic = inc.get("source") == "itic"
            if is_itic and inc.get("ageS", 0) > ITIC_OLD_S:
                continue
            ll = inc.get("lonlat")
            near = [cid for cid, box in boxes.items() if segs[cid] and _in_box(box, ll)]
            if not near:
                continue
            try:
                on = {str(s["segmentId"]) for s in city.segments_near(ll, NEAR_M)}
            except Exception:  # noqa: BLE001 จุดนี้ถามกราฟไม่ได้ ข้ามเฉพาะเหตุนี้
                continue
            hit = [cid for cid in near if segs[cid] & on]
            if not hit:
                continue
            labels = [str(x) for x in inc.get("labels") or []]
            if is_itic and not itic_fresh:
                labels.append("iTIC ไม่สด")
            tri = inc.get("triage")
            if not is_itic:
                labels.append(f"AI คัดกรองแล้ว: {tri['type']}" if tri and tri.get("type") else
                              ("AI คัดกรองแล้ว" if tri else "ยังไม่ได้คัดกรอง"))
            items.append({
                "key": inc["id"], "kind": "incident" if is_itic else "report",
                "textTh": inc.get("textTh"), "observedAt": inc.get("observedAt"),
                "source": "iTIC" if is_itic else "รายงานผู้ใช้",
                "labels": labels, "unconfirmed": bool(inc.get("unconfirmed")),
                "candidateIds": hit,
                "fact": f"{inc['source']}|{inc.get('kind')}|{inc.get('status')}|{inc.get('textTh')}",
            })
        note = "" if itic_fresh else "iTIC ไม่ตอบหรือไม่สด ใช้ข้อมูลล่าสุดที่มี"
        if not items:
            if not itic_live:
                return unavailable("iTIC ใช้ไม่ได้ จึงยังบอกไม่ได้ว่าไม่มีเหตุบนเส้นทาง")
            return {"status": "none_nearby", "note": note, "items": []}
        return {"status": "ok", "note": note, "items": items}
    return fetch
