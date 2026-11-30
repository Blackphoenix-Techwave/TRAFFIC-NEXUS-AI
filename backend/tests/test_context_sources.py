"""BE6 ชิ้น B (เหตุและรายงาน) C (อากาศ) D (ภาระ): ใช้ IncidentStore จริง กราฟ/อากาศ/ภาระปลอม ไม่ต่อเน็ต
ชิ้น E, F ยังไม่ทำ ต้องรายงาน unavailable"""
import re
from datetime import datetime, timedelta, timezone
from tn.city.incidents import IncidentStore
from tn.context import ContextService
TH = timezone(timedelta(hours=7))
NOW = datetime(2025, 11, 29, 12, 0, tzinfo=TH).timestamp()
A = [100.50, 13.70]   # จุดเหตุบนเส้น r1
B = [100.60, 13.80]
FAR = [100.80, 13.55]  # ไกลจากทุกเส้น
class Clock:
    def __init__(self, t=NOW):
        self.t = t
    def __call__(self):
        return self.t
class FakeCity:
    """segments_near คืนช่วงถนนตามตารางจุด (ปัดทศนิยม 4 ตำแหน่ง) และจดว่าถูกถามกี่ครั้ง"""
    def __init__(self, table=None):
        self.table, self.calls = table or {}, []
    def segments_near(self, lonlat, radius_m=60):
        self.calls.append((tuple(lonlat), radius_m))
        return [{"segmentId": s, "name": "ถนนทดสอบ", "distanceM": 5.0}
                for s in self.table.get((round(lonlat[0], 4), round(lonlat[1], 4)), [])]
def key(ll):
    return (round(ll[0], 4), round(ll[1], 4))
def cand(cid, segs, coords=None):
    return {"id": cid, "geometry": {"coordinates": coords or [A, [100.55, 13.75], B]}, "distanceM": 1000,
            "freeFlowS": 600, "roadNames": ["ถนนทดสอบ"], "overlapPct": 0, "segmentIds": segs,
            "closedSegmentIds": [], "steps": [], "labels": []}
def iso(epoch):
    return datetime.fromtimestamp(epoch, TH).isoformat(timespec="seconds")
def itic_event(eid, ll, *, age_s=600, icon="roadclosed", title="ปิดถนน", desc=""):
    return {"id": eid, "lon": ll[0], "lat": ll[1], "startsAt": iso(NOW - age_s), "icon": icon, "title": title,
            "description": desc}
def live(*events, status="live", stale=False):
    return {"status": status, "asOf": iso(NOW), "stale": stale, "events": list(events), "attribution": "iTIC"}
def no_net(points, timeout=None):
    raise OSError("ไม่ต่อเน็ต")
def build(*, city=None, itic=None, load_fn=None, weather_fn=no_net, store=None, clock=None, **kw):
    clock = clock or Clock()
    city = city or FakeCity()
    store = store or IncidentStore(clock=clock)
    it = itic if callable(itic) else (lambda: itic if itic is not None else live())
    return ContextService(city, store, it, None, load_fn, weather_fn=weather_fn, clock=clock, **kw)
def by_kind(out):
    return {s["kind"]: s for s in out["sources"]}
def ev_by_id(out):
    return {e["id"]: e for e in out["evidence"]}
# ================================================================ ชิ้น B
def test_itic_event_on_route_is_confirmed_incident_for_matching_candidate_only():
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city, itic=live(itic_event(7, A)))
    out = s.collect([cand("r1", ["s1", "s2"]), cand("r2", ["s9"])])
    assert len(out["perCandidate"]["r1"]) == 1 and out["perCandidate"]["r2"] == []
    e = ev_by_id(out)[out["perCandidate"]["r1"][0]]
    assert e["kind"] == "incident" and e["unconfirmed"] is False and e["source"] == "iTIC"
    assert "ปิดถนน" in e["textTh"] and e["ageS"] == 600
    assert by_kind(out)["incident"]["status"] == "ok"
    assert all(r == 30 for _, r in city.calls)  # A1: ช่วงถนนใกล้เหตุภายใน 30 ม.
def test_user_report_is_unconfirmed_report_and_pending_label():
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city)
    s.store.add(A, "น้ำท่วมขังหน้าปั๊ม")
    out = s.collect([cand("r1", ["s1"])])
    e = ev_by_id(out)[out["perCandidate"]["r1"][0]]
    assert e["kind"] == "report" and e["unconfirmed"] is True and e["source"] == "รายงานผู้ใช้"
    assert "น้ำท่วมขัง" in e["textTh"]
    assert any("ยังไม่ได้คัดกรอง" in l for l in e["labels"])
def test_triaged_report_labelled_and_dismissed_report_hidden():
    city = FakeCity({key(A): ["s1"], key(B): ["s1"]})
    s = build(city=city)
    keep = s.store.add(A, "รถเสียริมทาง")
    gone = s.store.add(B, "ล้อเล่นเฉย ๆ")
    s.store.apply_triage(keep["id"], {"relevant": True, "type": "brokendown", "confidence": 0.9, "reasonTh": "ok"})
    s.store.apply_triage(gone["id"], {"relevant": False, "type": None, "confidence": 0.8, "reasonTh": "ไม่เกี่ยว"})
    out = s.collect([cand("r1", ["s1"])])
    assert [e["textTh"] for e in out["evidence"]] == ["รถเสียริมทาง"]
    assert any("brokendown" in l for l in out["evidence"][0]["labels"])
    # เหตุ dismissed ยังอยู่ใน merged() แต่ไม่เข้าหลักฐาน (B5)
    assert any(i["status"] == "dismissed" for i in s.store.merged(live()))
def test_itic_older_than_7_days_not_in_evidence_but_kept_in_store():
    city = FakeCity({key(A): ["s1"]})
    old = itic_event(1, A, age_s=8 * 86400, title="ปิดถนนเก่า")
    new = itic_event(2, A, age_s=3 * 86400, title="ปิดถนนใหม่")
    s = build(city=city, itic=live(old, new))
    out = s.collect([cand("r1", ["s1"])])
    assert [e["textTh"] for e in out["evidence"]] == ["ปิดถนนใหม่"]
    assert len(s.store.merged(live(old, new))) == 2  # A2: ยังอยู่ใน GET /incidents
def test_event_far_from_route_does_not_query_graph():
    city = FakeCity({key(FAR): ["s1"]})
    s = build(city=city, itic=live(itic_event(3, FAR)))
    out = s.collect([cand("r1", ["s1"])])
    assert city.calls == []
    assert out["evidence"] == [] and by_kind(out)["incident"]["status"] == "none_nearby"
def test_near_route_but_other_segment_is_not_linked():
    city = FakeCity({key(A): ["other"]})
    out = build(city=city, itic=live(itic_event(4, A))).collect([cand("r1", ["s1"])])
    assert out["evidence"] == [] and by_kind(out)["incident"]["status"] == "none_nearby"
def test_itic_down_without_items_is_unavailable_not_none_nearby():
    out = build(itic=live(status="unavailable")).collect([cand("r1", ["s1"])])
    assert by_kind(out)["incident"]["status"] == "unavailable"
def test_itic_down_still_returns_user_reports_with_note():
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city, itic=live(status="unavailable"))
    s.store.add(A, "ถนนลื่น")
    out = s.collect([cand("r1", ["s1"])])
    st = by_kind(out)["incident"]
    assert st["status"] == "ok" and "iTIC" in st["note"]
    assert len(out["evidence"]) == 1
def test_itic_fn_raising_is_survivable():
    def boom():
        raise RuntimeError("พิกัด 13.7563,100.5018")
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city, itic=boom)
    s.store.add(A, "รถติด")
    out = s.collect([cand("r1", ["s1"])])
    assert len(out["evidence"]) == 1 and "13.75" not in str(out["sources"])
def test_stale_itic_marks_items():
    city = FakeCity({key(A): ["s1"]})
    out = build(city=city, itic=live(itic_event(5, A), stale=True)).collect([cand("r1", ["s1"])])
    assert any("ไม่สด" in l for l in out["evidence"][0]["labels"])
def test_evidence_text_has_no_coordinates_or_links():
    city = FakeCity({key(A): ["s1"]})
    ev = itic_event(6, A, title="ปิดซ้ายสุด", desc="ดู https://x.co/a พิกัด 13.7000, 100.5000")
    out = build(city=city, itic=live(ev)).collect([cand("r1", ["s1"])])
    t = out["evidence"][0]["textTh"]
    assert "http" not in t and not re.search(r"\d+\.\d{3,}", t)
def test_incident_ids_stable_and_report_sorted_after_confirmed():
    clock = Clock()
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city, itic=live(itic_event(8, A)), clock=clock)
    s.store.add(A, "รายงาน")
    first = s.collect([cand("r1", ["s1"])])
    clock.t += 120
    second = s.collect([cand("r1", ["s1"])])
    assert first["perCandidate"] == second["perCandidate"] and first["fingerprint"] == second["fingerprint"]
    kinds = [ev_by_id(first)[i]["unconfirmed"] for i in first["perCandidate"]["r1"]]
    assert kinds == [False, True]
def test_triage_change_moves_fingerprint():
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city)
    r = s.store.add(A, "น้ำท่วม")
    f1 = s.collect([cand("r1", ["s1"])])["fingerprint"]
    s.store.apply_triage(r["id"], {"relevant": True, "type": "flood", "confidence": 0.7, "reasonTh": "x"})
    assert s.collect([cand("r1", ["s1"])])["fingerprint"] != f1
# ================================================================ ชิ้น C
def hourly(code=0, precip=0.0, vis=20000.0, gust=10.0, *, start=NOW - 3600, n=72):
    ts = [int(start + 3600 * k) for k in range(n)]
    return {"time": ts, "precipitation": [precip] * n, "weather_code": [code] * n,
            "visibility": [vis] * n, "wind_gusts_10m": [gust] * n}
class FakeForecast:
    def __init__(self, per_point=None, default=None):
        self.per_point, self.default, self.calls = per_point or {}, default or hourly(), []
    def __call__(self, points, timeout=None):
        self.calls.append((list(points), timeout))
        return [self.per_point.get((round(la, 4), round(lo, 4)), self.default) for la, lo in points]
def test_weather_points_are_lat_lon_start_mid_end_with_timeout():
    fc = FakeForecast()
    build(weather_fn=fc).collect([cand("r1", ["s1"], [A, [100.55, 13.75], B])])
    pts, timeout = fc.calls[0]
    assert pts == [(13.70, 100.50), (13.75, 100.55), (13.80, 100.60)]  # (lat, lon) กลับด้าน
    assert 0 < timeout <= 4
def test_weather_one_call_for_all_candidates():
    fc = FakeForecast()
    build(weather_fn=fc).collect([cand("r1", ["s1"]), cand("r2", ["s2"], [[100.4, 13.6], [100.45, 13.65]])])
    assert len(fc.calls) == 1 and len(fc.calls[0][0]) == 3 + 2
def test_weather_uses_forecast_one_hour_ahead_and_worst_point():
    h_clear, h_rain = hourly(), hourly()
    # ฝนหนักเฉพาะชั่วโมง now+1h ที่จุดกลาง (ชั่วโมงอื่นแจ่มใส)
    k = h_rain["time"].index(int(NOW + 3600))
    h_rain["precipitation"][k], h_rain["weather_code"][k] = 9.0, 65
    fc = FakeForecast({(13.75, 100.55): h_rain})
    out = build(weather_fn=fc).collect([cand("r1", ["s1"], [A, [100.55, 13.75], B])])
    e = out["evidence"][0]
    assert e["kind"] == "weather" and "ฝนหนัก" in e["textTh"] and "9 มม./ชม." in e["textTh"]
    assert e["source"].startswith("Open-Meteo") and any("พยากรณ์" in l for l in e["labels"])
    assert by_kind(out)["weather"]["status"] == "ok"
def test_weather_never_exposes_slowdown_or_coordinates():
    out = build(weather_fn=FakeForecast(default=hourly(95, 9.0, 400.0, 85.0))).collect([cand("r1", ["s1"])])
    blob = str(out)
    assert "slowdown" not in blob.lower() and "%" not in blob and "ชะลอ" not in blob
    assert not re.search(r"\d+\.\d{3,}", blob.replace(out["fingerprint"], ""))
def test_weather_same_conditions_share_one_evidence():
    out = build(weather_fn=FakeForecast()).collect([cand("r1", ["s1"]), cand("r2", ["s2"], [[100.4, 13.6], [100.45, 13.65]])])
    assert len(out["evidence"]) == 1
    assert out["perCandidate"]["r1"] == out["perCandidate"]["r2"]
def test_weather_different_conditions_per_candidate():
    fc = FakeForecast({(13.6, 100.4): hourly(65, 9.0), (13.65, 100.45): hourly(65, 9.0)})
    out = build(weather_fn=fc).collect([cand("r1", ["s1"]), cand("r2", ["s2"], [[100.4, 13.6], [100.45, 13.65]])])
    assert len(out["evidence"]) == 2 and out["perCandidate"]["r1"] != out["perCandidate"]["r2"]
def test_weather_forecast_beyond_horizon_reports_unavailable_without_inventing():
    old = hourly(start=NOW - 40 * 3600, n=10)  # หมดอายุไปแล้ว
    out = build(weather_fn=FakeForecast(default=old)).collect([cand("r1", ["s1"])])
    st = by_kind(out)["weather"]
    assert st["status"] == "unavailable" and out["evidence"] == []
def test_weather_hour_without_values_gives_no_evidence():
    empty = {"time": [int(NOW + 3600)], "precipitation": [None], "weather_code": [None],
             "visibility": [None], "wind_gusts_10m": [None]}
    out = build(weather_fn=FakeForecast(default=empty)).collect([cand("r1", ["s1"])])
    assert by_kind(out)["weather"]["status"] == "unavailable" and out["evidence"] == []
def test_weather_wrong_length_result_is_unavailable():
    out = build(weather_fn=lambda pts, timeout=None: []).collect([cand("r1", ["s1"])])
    assert by_kind(out)["weather"]["status"] == "unavailable"
def test_weather_failure_note_has_no_message_and_candidate_without_geometry():
    def boom(points, timeout=None):
        raise OSError("13.7563,100.5018")
    out = build(weather_fn=boom).collect([cand("r1", ["s1"])])
    st = by_kind(out)["weather"]
    assert st["status"] == "unavailable" and "13.75" not in st["note"]
    c = cand("r1", ["s1"])
    c["geometry"] = {"coordinates": []}
    assert by_kind(build(weather_fn=FakeForecast()).collect([c]))["weather"]["status"] == "unavailable"
def test_weather_stale_after_failure_keeps_last_fact():
    clock = Clock()
    state = {"fail": False}
    fc = FakeForecast(default=hourly(63, 4.0))
    def fn(points, timeout=None):
        if state["fail"]:
            raise OSError
        return fc(points, timeout)
    s = build(weather_fn=fn, clock=clock)
    ok = s.collect([cand("r1", ["s1"])])
    state["fail"] = True
    clock.t += 200
    again = s.collect([cand("r1", ["s1"])])
    assert by_kind(again)["weather"]["status"] == "stale"
    assert again["perCandidate"] == ok["perCandidate"] and again["fingerprint"] == ok["fingerprint"]
def test_weather_fingerprint_ignores_small_changes_and_time():
    clock = Clock()
    box = {"fc": FakeForecast(default=hourly(63, 4.0, 9000.0, 12.0))}
    s = build(weather_fn=lambda p, timeout=None: box["fc"](p, timeout), clock=clock)
    f1 = s.collect([cand("r1", ["s1"])])["fingerprint"]
    clock.t += 1800
    box["fc"] = FakeForecast(default=hourly(63, 4.4, 9500.0, 15.0, start=clock.t - 3600))  # ค่าขยับในช่วงเดิม
    assert s.collect([cand("r1", ["s1"])])["fingerprint"] == f1
    box["fc"] = FakeForecast(default=hourly(65, 9.0, 9500.0, 15.0, start=clock.t - 3600))
    assert s.collect([cand("r1", ["s1"])])["fingerprint"] != f1
# ================================================================ ชิ้น D
def test_load_splits_user_and_simulated_and_passes_segment_ids():
    seen = []
    def load_fn(segs):
        seen.append(list(segs))
        return {"user": 3, "simulated": 12}
    out = build(load_fn=load_fn).collect([cand("r1", ["s1", "s2"])])
    assert seen == [["s1", "s2"]]
    e = out["evidence"][-1] if len(out["evidence"]) == 1 else next(x for x in out["evidence"] if x["kind"] == "load")
    assert "ผู้ใช้จริงบนเส้นนี้ 3 คน" in e["textTh"] and "ผู้ใช้จำลอง (SIMULATED) 12 คน" in e["textTh"]
    assert "SIMULATED" in e["labels"] and by_kind(out)["load"]["status"] == "ok"
def test_load_zero_simulated_has_no_simulated_label_and_is_per_candidate():
    out = build(load_fn=lambda segs: {"user": 1 if segs == ["s1"] else 0, "simulated": 0}).collect(
        [cand("r1", ["s1"]), cand("r2", ["s2"])])
    ev = ev_by_id(out)
    t1 = ev[out["perCandidate"]["r1"][0]]["textTh"]
    t2 = ev[out["perCandidate"]["r2"][0]]["textTh"]
    assert "จริงบนเส้นนี้ 1 คน" in t1 and "จริงบนเส้นนี้ 0 คน" in t2
    assert all(e["labels"] == [] for e in out["evidence"])
def test_load_unavailable_without_load_fn():
    out = build(load_fn=None).collect([cand("r1", ["s1"])])
    assert by_kind(out)["load"]["status"] == "unavailable" and not any(e["kind"] == "load" for e in out["evidence"])
def test_load_fn_failure_and_bad_shapes():
    def boom(segs):
        raise RuntimeError("พิกัด 13.7563,100.5018")
    out = build(load_fn=boom).collect([cand("r1", ["s1"])])
    assert by_kind(out)["load"]["status"] == "unavailable" and "13.75" not in str(out["sources"])
    for bad in (None, {"user": 1}, {"user": -1, "simulated": 0}, {"user": "2", "simulated": 0}, {"user": True, "simulated": 0}):
        assert by_kind(build(load_fn=lambda s, b=bad: b).collect([cand("r1", ["s1"])]))["load"]["status"] == "unavailable"
def test_load_partial_failure_keeps_good_candidates_with_note():
    def fn(segs):
        if segs == ["s2"]:
            raise OSError
        return {"user": 2, "simulated": 0}
    out = build(load_fn=fn).collect([cand("r1", ["s1"]), cand("r2", ["s2"])])
    st = by_kind(out)["load"]
    assert st["status"] == "ok" and "1 จาก 2" in st["note"]
    assert len(out["perCandidate"]["r1"]) == 1 and out["perCandidate"]["r2"] == []
def test_load_does_not_move_fingerprint():
    box = {"n": 1}
    s = build(load_fn=lambda segs: {"user": box["n"], "simulated": 0})
    f1 = s.collect([cand("r1", ["s1"])])["fingerprint"]
    box["n"] = 40
    assert s.collect([cand("r1", ["s1"])])["fingerprint"] == f1
def test_candidate_without_segment_ids_skipped_by_load():
    out = build(load_fn=lambda segs: {"user": 1, "simulated": 0}).collect([cand("r1", [])])
    assert by_kind(out)["load"]["status"] == "unavailable"
# ================================================================ ทั้งชุด · E, F ยังไม่ทำ
def test_event_history_camera_report_unavailable_and_all_pieces_together():
    city = FakeCity({key(A): ["s1"]})
    s = build(city=city, itic=live(itic_event(1, A)), weather_fn=FakeForecast(default=hourly(63, 4.0)),
              load_fn=lambda segs: {"user": 2, "simulated": 5})
    out = s.collect([cand("r1", ["s1"])])
    st = by_kind(out)
    assert [x["kind"] for x in out["sources"]] == ["incident", "weather", "event", "history", "camera", "load"]
    assert [st[k]["status"] for k in ("incident", "weather", "load")] == ["ok", "ok", "ok"]
    assert all(st[k]["status"] == "unavailable" and st[k]["note"] for k in ("event", "history", "camera"))
    assert {e["kind"] for e in out["evidence"]} == {"incident", "weather", "load"}
    assert len(out["perCandidate"]["r1"]) == 3
