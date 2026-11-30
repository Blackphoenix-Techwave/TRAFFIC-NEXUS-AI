"""BE6 ชิ้น A: โครง ContextService ใช้ store และแหล่งปลอม ไม่ต่อเน็ต (ชิ้น B–D ดู test_context_sources.py)"""
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest

from tn.context import ContextService
from tn.context.common import bucket, clean_text

TH = timezone(timedelta(hours=7))
NOW = datetime(2025, 11, 29, 12, 0, tzinfo=TH).timestamp()
SOURCE_KINDS = ["incident", "weather", "event", "history", "camera", "load"]


class Clock:
    def __init__(self, t=NOW):
        self.t = t

    def __call__(self):
        return self.t


class FakeStore:
    def __init__(self):
        self.calls = 0

    def merged(self, itic):
        self.calls += 1
        return []


def cands(*ids, seg=None):
    return [{"id": i, "geometry": {"coordinates": [[100.5, 13.7], [100.6, 13.8]]}, "distanceM": 1000,
             "freeFlowS": 600, "roadNames": ["ถนนทดสอบ"], "overlapPct": 0, "segmentIds": (seg or {}).get(i, [i + "s"]),
             "closedSegmentIds": [], "steps": [], "labels": []} for i in ids]


def item(key, text="ทดสอบ", kind="incident", **kw):
    return {"key": key, "kind": kind, "textTh": text, "source": "ปลอม", "observedAt": NOW - 60, **kw}


def _no_net(points, timeout=None):
    raise OSError("ไม่ต่อเน็ตในเทส")
def svc(sources=None, clock=None, **kw):
    kw.setdefault("weather_fn", _no_net)  # ค่าเริ่มต้นของ weather ต่อ Open-Meteo จริง เทสต้องไม่ต่อเน็ต
    return ContextService(city=object(), store=FakeStore(), itic_fn=lambda: {}, vision_fn=None, load_fn=None,
                          sources=sources, clock=clock or Clock(), **kw)


def by_kind(out):
    return {s["kind"]: s for s in out["sources"]}


# ---------------------------------------------------------------- รูปผลลัพธ์และแหล่งที่ยังไม่ทำ

def test_unimplemented_sources_report_unavailable_one_each():
    out = svc().collect(cands("r1", "r2"))
    assert [s["kind"] for s in out["sources"]] == SOURCE_KINDS
    assert all(s["status"] == "unavailable" and s["note"] for s in out["sources"])
    assert out["evidence"] == []
    assert out["perCandidate"] == {"r1": [], "r2": []}
    assert isinstance(out["fingerprint"], str) and out["fingerprint"]


def test_each_source_has_its_own_file():
    import importlib
    for f in ("incidents", "weather", "events", "history", "camera", "load"):
        m = importlib.import_module(f"tn.context.sources.{f}")
        assert m.NAME in SOURCE_KINDS and m.TIMEOUT_S > 0


def test_evidence_shape_and_candidate_mapping():
    s = svc({"incident": lambda c: [item("a", "ถนนปิด", candidateIds=["r1"]), item("b", "ฝนตก", kind="weather")]})
    out = s.collect(cands("r1", "r2"))
    ev = {e["id"]: e for e in out["evidence"]}
    assert len(ev) == 2
    e = next(e for e in ev.values() if e["textTh"] == "ถนนปิด")
    assert set(e) == {"id", "kind", "textTh", "observedAt", "ageS", "source", "labels", "unconfirmed"}
    assert e["ageS"] == 60 and e["observedAt"].endswith("+07:00") and e["unconfirmed"] is False
    assert len(out["perCandidate"]["r1"]) == 2 and len(out["perCandidate"]["r2"]) == 1
    assert out["perCandidate"]["r2"][0] != e["id"]
    assert by_kind(out)["incident"]["status"] == "ok"


def test_empty_source_is_none_nearby_not_filled():
    out = svc({"incident": lambda c: []}).collect(cands("r1"))
    assert by_kind(out)["incident"]["status"] == "none_nearby"
    assert out["evidence"] == []


def test_ids_stable_across_calls_and_time():
    clock = Clock()
    s = svc({"incident": lambda c: [item("a"), item("b")]}, clock=clock)
    first = s.collect(cands("r1"))
    clock.t += 500
    second = s.collect(cands("r1"))
    assert first["perCandidate"] == second["perCandidate"]
    assert second["evidence"][0]["ageS"] > first["evidence"][0]["ageS"]
    assert svc({"incident": lambda c: [item("a")]}).collect(cands("r1"))["perCandidate"] == \
        svc({"incident": lambda c: [item("a")]}).collect(cands("r1"))["perCandidate"]


def test_default_incident_source_reads_store_once_per_collect():
    s = svc()
    s.collect(cands("r1"))
    assert s.store.calls == 1  # ชิ้น B: เรียก store.merged(itic_fn()) ครั้งเดียวต่อรอบ


def test_no_candidates():
    out = svc().collect([])
    assert out["perCandidate"] == {} and out["evidence"] == []


# ---------------------------------------------------------------- จำกัดและเรียงลำดับ

def test_cap_per_candidate_confirmed_first():
    items = [item(f"u{i}", f"รายงาน {i}", kind="report", unconfirmed=True, observedAt=NOW - 10) for i in range(8)]
    items += [item(f"c{i}", f"เหตุ {i}", observedAt=NOW - 1000 - i) for i in range(6)]
    out = svc({"incident": lambda c: items}).collect(cands("r1"))
    ids = out["perCandidate"]["r1"]
    assert len(ids) == 10
    ev = {e["id"]: e for e in out["evidence"]}
    flags = [ev[i]["unconfirmed"] for i in ids]
    assert flags == [False] * 6 + [True] * 4
    assert len(out["evidence"]) == 10


def test_duplicate_keys_collapse():
    out = svc({"incident": lambda c: [item("a"), item("a")]}).collect(cands("r1"))
    assert len(out["perCandidate"]["r1"]) == 1


def test_text_cleaned_links_and_coordinates():
    t = clean_text("ดูที่ https://x.co/abc และ www.a.com พิกัด 13.7563, 100.5018 ใกล้ 100.50181 ช้า 30 นาที")
    assert "http" not in t and "www" not in t and "13.75" not in t and "100.50" not in t
    assert "30 นาที" in t
    assert len(clean_text("ก" * 500)) <= 200
    out = svc({"incident": lambda c: [item("a", "ปิดถนน 13.7563,100.5018 https://x.y")]}).collect(cands("r1"))
    assert out["evidence"][0]["textTh"] == "ปิดถนน"


def test_malformed_and_tomtom_items_dropped():
    bad = [{"kind": "incident", "textTh": "ไม่มี key"}, item("k", kind="nope"), item("e", ""),
           item("t", "จราจร", source="TomTom"), item("ok", "ปกติ")]
    out = svc({"incident": lambda c: bad}).collect(cands("r1"))
    assert [e["textTh"] for e in out["evidence"]] == ["ปกติ"]
    assert "ข้าม" in by_kind(out)["incident"]["note"]


# ---------------------------------------------------------------- fingerprint

def test_fingerprint_ignores_time_age_and_load_and_bucketed():
    clock = Clock()
    load = {"n": 1}
    def src(c):
        return [item("a", "เหตุ", fact="เหตุ"), item("l", f"ผู้ใช้ {load['n']} คน", kind="load", fact=str(load["n"]))]
    s = svc({"incident": src}, clock=clock)
    f1 = s.collect(cands("r1"))["fingerprint"]
    clock.t += 3000
    load["n"] = 9
    assert s.collect(cands("r1"))["fingerprint"] == f1
    assert bucket(3, [5, 10]) == 0 and bucket(7, [5, 10]) == 1 and bucket(50, [5, 10]) == 2 and bucket(None, [5]) is None


def test_fingerprint_changes_with_facts_and_candidates():
    def f(text, ids=("r1",)):
        return svc({"incident": lambda c: [item("a", text)]}).collect(cands(*ids))["fingerprint"]
    assert f("ก") != f("ข")
    assert f("ก") != f("ก", ("r1", "r2"))
    assert f("ก") == f("ก")


# ---------------------------------------------------------------- ช้า · ล่ม · cache เก่า

def test_slow_source_times_out_others_still_returned():
    gate = threading.Event()
    def slow(c):
        gate.wait(5)
        return [item("late")]
    s = svc({"incident": slow, "weather": lambda c: [item("w", "ฝน", kind="weather")]},
            timeouts={"incident": 0.1})
    t0 = time.monotonic()
    out = s.collect(cands("r1"))
    gate.set()
    assert time.monotonic() - t0 < 1.0
    st = by_kind(out)
    assert st["incident"]["status"] == "unavailable" and st["weather"]["status"] == "ok"
    assert [e["textTh"] for e in out["evidence"]] == ["ฝน"]


def test_total_budget_bounds_collect():
    gate = threading.Event()
    def slow(c):
        gate.wait(5)
        return []
    names = {n: slow for n in ("incident", "weather", "event", "history", "camera", "load")}
    s = svc(names, timeouts={n: 10 for n in names}, total_timeout_s=0.3)
    t0 = time.monotonic()
    out = s.collect(cands("r1"))
    gate.set()
    assert time.monotonic() - t0 < 1.5
    assert all(x["status"] == "unavailable" for x in out["sources"])


def test_slow_call_not_fired_twice_while_in_flight():
    gate = threading.Event()
    calls = []
    def slow(c):
        calls.append(1)
        gate.wait(5)
        return [item("a", "มาช้า")]
    s = svc({"incident": slow}, timeouts={"incident": 0.05})
    assert by_kind(s.collect(cands("r1")))["incident"]["status"] == "unavailable"
    assert by_kind(s.collect(cands("r1")))["incident"]["status"] == "unavailable"
    assert len(calls) == 1  # รอผลเดิม ไม่ยิงซ้ำ
    gate.set()
    time.sleep(0.1)
    s._timeouts["incident"] = 1.0
    out = s.collect(cands("r1"))
    assert len(calls) == 2 and by_kind(out)["incident"]["status"] == "ok"  # ผลเสร็จแล้ว รอบนี้เรียกใหม่ได้


def test_exception_not_propagated_and_note_has_no_message():
    def boom(c):
        raise RuntimeError("พิกัด 13.7563,100.5018")
    out = svc({"incident": boom}).collect(cands("r1"))
    st = by_kind(out)["incident"]
    assert st["status"] == "unavailable" and "13.75" not in st["note"] and "RuntimeError" in st["note"]


def test_failure_after_success_keeps_last_facts_as_stale():
    clock = Clock()
    state = {"fail": False}
    def src(c):
        if state["fail"]:
            raise OSError("down")
        return [item("a", "ถนนปิด")]
    s = svc({"incident": src}, clock=clock)
    ok = s.collect(cands("r1"))
    state["fail"] = True
    clock.t += 120
    st = s.collect(cands("r1"))
    assert by_kind(st)["incident"]["status"] == "stale"
    assert st["perCandidate"] == ok["perCandidate"] and st["fingerprint"] == ok["fingerprint"]
    assert st["evidence"][0]["ageS"] == ok["evidence"][0]["ageS"] + 120  # อายุนับต่อจริง ไม่ปลอมว่าสด
    assert any("ล่าสุด" in l for l in st["evidence"][0]["labels"])
    clock.t += 5000  # เก่าเกินกำหนด
    gone = s.collect(cands("r1"))
    assert by_kind(gone)["incident"]["status"] == "unavailable" and gone["evidence"] == []


def test_stale_cache_is_per_corridor():
    state = {"fail": False}
    def src(c):
        if state["fail"]:
            raise OSError
        return [item("a", "เหตุ")]
    s = svc({"incident": src})
    s.collect(cands("r1", seg={"r1": ["x"]}))
    state["fail"] = True
    assert by_kind(s.collect(cands("r1", seg={"r1": ["y"]})))["incident"]["status"] == "unavailable"
    assert by_kind(s.collect(cands("r1", seg={"r1": ["x"]})))["incident"]["status"] == "stale"


def test_source_reporting_unavailable_falls_back_to_last_facts():
    state = {"down": False}
    def src(c):
        return {"status": "unavailable", "note": "feed ล่ม"} if state["down"] else [item("a", "เหตุ")]
    s = svc({"incident": src})
    s.collect(cands("r1"))
    state["down"] = True
    assert by_kind(s.collect(cands("r1")))["incident"]["status"] == "stale"


def test_injected_sources_can_be_added_or_replaced_individually():
    s = svc({"load": lambda c: [item("l", "ผู้ใช้ 2 คน จำลอง 1 คน", kind="load")]})
    st = by_kind(s.collect(cands("r1")))
    assert st["load"]["status"] == "ok" and st["weather"]["status"] == "unavailable"
