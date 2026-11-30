"""ContextService: รวมข้อมูลหลายแหล่งเป็นหลักฐานต่อเส้นทาง (BE6 ชิ้น A: โครงและรูปข้อมูล)

collect(candidates) -> {"evidence": [Evidence], "perCandidate": {"r1": [id]}, "sources": [Source], "fingerprint": str}

แหล่ง = ฟังก์ชัน fetch(candidates) คืน {"status": ok|none_nearby|unavailable, "note": str, "items": [item]}
หรือ list ของ item (ว่าง = none_nearby) item:
  key        ข้อความที่คงที่ของข้อเท็จจริงนั้น (ใช้สร้าง id)  จำเป็น
  kind       หนึ่งใน EVIDENCE_KINDS  จำเป็น
  textTh     ข้อความไทยสั้น ๆ  จำเป็น
  observedAt ISO 8601 หรือ unix เวลา (ไม่ใส่ = ตอนรวมข้อมูล)
  source     ชื่อที่มาที่แสดง
  labels     list[str] · unconfirmed  bool
  candidateIds  เส้นที่เกี่ยวข้อง (ไม่ใส่ = ทุกเส้น)
  fact       ค่าที่เข้า fingerprint (ไม่ใส่ = textTh) ต้องไม่มีเวลาหรืออายุ ค่าตัวเลขให้จัดช่วงด้วย common.bucket

กติกา: แต่ละแหล่งมี timeout ของตัวเอง รวมไม่เกิน total_timeout_s · รันขนานกัน ·
แหล่งที่ยังช้าอยู่รอผลเดิม ไม่ยิงซ้ำ (ผลที่มาช้าถูกเก็บไว้ใช้รอบหน้า) ·
แหล่งล่ม/ช้า ใช้ข้อเท็จจริงล่าสุดของแหล่งนั้น (status stale) ถ้ายังไม่เก่าเกิน stale_max_age_s ไม่งั้น unavailable ·
ห้าม TomTom, ห้ามเติมค่าเอง, ไม่ log และไม่เอาข้อความข้อผิดพลาดมาใส่ใน note (อาจมีพิกัด)
"""
from __future__ import annotations

import hashlib
import threading
import time

from tn.context.common import EVIDENCE_KINDS, clean_text, iso_th, to_epoch
from tn.context.sources import DEFAULT_TIMEOUTS, ORDER, build_defaults

MAX_PER_CANDIDATE = 10
TOTAL_TIMEOUT_S = 6.0
STALE_MAX_AGE_S = 900.0
STALE_LABEL = "ข้อมูลล่าสุดที่เก็บไว้ (แหล่งไม่ตอบ)"


class _Call:
    """การเรียกแหล่งหนึ่งครั้งในเธรด daemon รอได้หลายคนโดยไม่เรียกซ้ำ"""

    def __init__(self, fn, candidates, on_done):
        self.done = threading.Event()
        self.result = None
        self.error = None
        self._fn, self._cands, self._on_done = fn, candidates, on_done
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        try:
            self.result = self._fn(self._cands)
        except BaseException as e:  # noqa: BLE001 ล้มเงียบ ๆ เก็บเฉพาะชนิด
            self.error = type(e).__name__
        finally:
            try:
                self._on_done(self)
            finally:
                self.done.set()


def _norm_item(raw):
    """คืน item ที่ผ่านการตรวจ หรือ None"""
    if not isinstance(raw, dict):
        return None
    key, kind = raw.get("key"), raw.get("kind")
    text = clean_text(raw.get("textTh"))
    if key in (None, "") or kind not in EVIDENCE_KINDS or not text:
        return None
    labels = [str(x) for x in (raw.get("labels") or []) if x]
    source = str(raw.get("source") or "")
    if "tomtom" in (source + " ".join(labels)).lower():
        return None  # ข้อมูล TomTom ห้ามเข้า AI
    ids = raw.get("candidateIds")
    return {
        "key": str(key), "kind": kind, "textTh": text,
        "observedAt": to_epoch(raw.get("observedAt")),
        "source": source, "labels": labels, "unconfirmed": bool(raw.get("unconfirmed")),
        "candidateIds": None if ids is None else [str(i) for i in ids],
        "fact": str(raw["fact"]) if raw.get("fact") is not None else text,
    }


def _norm_result(res):
    """คืน (status, note, items) status ∈ ok|none_nearby|unavailable"""
    if isinstance(res, (list, tuple)):
        res = {"status": "ok" if res else "none_nearby", "items": list(res)}
    if not isinstance(res, dict):
        return "unavailable", "แหล่งคืนรูปที่ไม่รู้จัก", []
    status = res.get("status")
    note = clean_text(res.get("note"), 120)
    if status == "unavailable":
        return "unavailable", note or "ใช้ไม่ได้", []
    raw = res.get("items") or []
    items = [i for i in (_norm_item(r) for r in raw) if i]
    dropped = len(raw) - len(items)
    if dropped:
        note = (note + " " if note else "") + f"ข้ามรายการรูปไม่ถูกต้อง {dropped} รายการ"
    if not items:
        return ("none_nearby" if not dropped else "unavailable"), note, []
    return "ok", note, items


class ContextService:
    def __init__(self, city, store, itic_fn, vision_fn, load_fn, *, weather_fn=None, calendar_fn=None,
                 sources=None, timeouts=None, total_timeout_s=TOTAL_TIMEOUT_S,
                 max_per_candidate=MAX_PER_CANDIDATE, stale_max_age_s=STALE_MAX_AGE_S, clock=time.time):
        self.city, self.store = city, store
        self._sources = build_defaults(city=city, store=store, itic_fn=itic_fn, vision_fn=vision_fn,
                                       load_fn=load_fn, weather_fn=weather_fn, calendar_fn=calendar_fn, clock=clock)
        self._sources.update(sources or {})  # ฉีดทีละแหล่ง (เทสหรือเพิ่มแหล่งใหม่)
        self._timeouts = {**DEFAULT_TIMEOUTS, **(timeouts or {})}
        self._order = list(ORDER) + [n for n in self._sources if n not in ORDER]
        self.total_timeout_s = total_timeout_s
        self.max_per_candidate = max_per_candidate
        self.stale_max_age_s = stale_max_age_s
        self._clock = clock
        self._lock = threading.Lock()
        self._inflight = {}   # (source, corridorKey) -> _Call
        self._last_good = {}  # (source, corridorKey) -> (t, items)

    # ---- การเรียกแหล่ง
    @staticmethod
    def _corridor_key(candidates):
        raw = "|".join(f"{c.get('id')}:{','.join(map(str, c.get('segmentIds') or []))}" for c in candidates)
        return hashlib.sha1(raw.encode()).hexdigest()[:12]

    def _start(self, name, ckey, candidates):
        k = (name, ckey)
        with self._lock:
            call = self._inflight.get(k)
            if call is not None:
                return call  # ยังช้าอยู่ รอผลเดิม ไม่ยิงซ้ำ

            def on_done(c, k=k):
                with self._lock:
                    if self._inflight.get(k) is c:
                        del self._inflight[k]
                    if c.error is None:
                        status, _, items = _norm_result(c.result)
                        if status in ("ok", "none_nearby"):
                            self._last_good[k] = (self._clock(), items)

            call = _Call(self._sources[name], candidates, on_done)
            if not call.done.is_set():
                self._inflight[k] = call
            return call

    def _gather(self, candidates):
        ckey = self._corridor_key(candidates)
        deadline = time.monotonic() + self.total_timeout_s
        calls = {n: self._start(n, ckey, candidates) for n in self._order}
        out = {}
        for name in self._order:
            call = calls[name]
            wait = max(0.0, min(self._timeouts.get(name, 2.0), deadline - time.monotonic()))
            finished = call.done.wait(wait)
            if finished and call.error is None:
                status, note, items = _norm_result(call.result)
                if status != "unavailable":
                    out[name] = (status, note, items)
                    continue
            else:
                note = "แหล่งไม่ตอบทันเวลา" if not finished else f"แหล่งล้มเหลว ({call.error})"
                status, items = "unavailable", []
            out[name] = self._fallback(name, ckey, status, note, items)
        return out

    def _fallback(self, name, ckey, status, note, items):
        last = self._last_good.get((name, ckey))
        if last and self._clock() - last[0] <= self.stale_max_age_s:
            return "stale", "แหล่งไม่ตอบ ใช้ข้อเท็จจริงล่าสุดที่เก็บไว้", last[1]
        return status, note, items

    # ---- ประกอบผล
    def collect(self, candidates):
        candidates = list(candidates or [])
        now = self._clock()
        results = self._gather(candidates) if candidates else {}
        ids = [str(c.get("id")) for c in candidates]
        pool = {cid: [] for cid in ids}
        evidence = {}
        sources = []
        for name in self._order:
            if name not in results:
                continue
            status, note, items = results[name]
            sources.append({"kind": name, "status": status, "note": note})
            for it in items:
                eid = _eid(it["kind"], name, it["key"])
                obs = it["observedAt"] if it["observedAt"] is not None else now
                labels = list(it["labels"]) + ([STALE_LABEL] if status == "stale" else [])
                ev = {"id": eid, "kind": it["kind"], "textTh": it["textTh"], "observedAt": iso_th(obs),
                      "ageS": max(0, int(now - obs)), "source": it["source"], "labels": labels,
                      "unconfirmed": it["unconfirmed"]}
                targets = ids if it["candidateIds"] is None else [i for i in ids if i in it["candidateIds"]]
                for cid in targets:
                    pool[cid].append((it["unconfirmed"], -obs, eid, ev, it["fact"], it["kind"]))
        per, facts = {}, {}
        for cid in ids:
            uniq = {r[2]: r for r in pool[cid]}  # id ซ้ำ (key ซ้ำในแหล่งเดียว) เก็บอันเดียว
            chosen = sorted(uniq.values(), key=lambda r: r[:3])[: self.max_per_candidate]
            per[cid] = [r[2] for r in chosen]
            facts[cid] = sorted((r[2], r[4]) for r in chosen if r[5] != "load")  # ภาระไม่เข้า fingerprint
            for r in chosen:
                evidence.setdefault(r[2], r[3])
        # แหล่งที่ stale ยังนับว่ามี ไม่ให้ fingerprint ขยับตอนแหล่งล่มชั่วคราว
        avail = [(s["kind"], s["status"] != "unavailable") for s in sources]
        return {"evidence": [evidence[e] for e in sorted(evidence)], "perCandidate": per, "sources": sources,
                "fingerprint": _fingerprint(ids, facts, avail)}


def _eid(kind, source, key):
    return f"{kind[:3]}-{hashlib.sha1(f'{source}|{key}'.encode()).hexdigest()[:8]}"


def _fingerprint(ids, facts, avail):
    raw = repr((sorted(ids), sorted(facts.items()), sorted(avail)))
    return hashlib.sha1(raw.encode()).hexdigest()[:16]
