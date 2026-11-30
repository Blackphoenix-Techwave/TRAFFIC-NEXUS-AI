import sys
import threading
import types
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tn.city import incidents as inc_mod
from tn.city import live, routes
from tn.city.incidents import IncidentStore
from tn.city.live import LiveFeed
from tn.schema import ModelError

TH = timezone(timedelta(hours=7))
NOW = datetime(2025, 11, 29, 12, 0, tzinfo=TH).timestamp()
IN_AREA = [100.538285, 13.76493]


class Clock:
    def __init__(self, t=NOW):
        self.t = t

    def __call__(self):
        return self.t


def ev(eid="1", icon="roadclosed", start_h=-1, stop_h=2, lon=100.5, lat=13.7, **kw):
    d = {"id": eid, "icon": icon, "kind_th": "ปิดถนน", "emoji": "⛔", "title": "ปิดถนน ทดสอบ", "title_en": "", "description": "รายละเอียด",
         "severity": 2, "lat": lat, "lon": lon, "contributor": "x", "simFactor": 0.15,
         "startsAt": datetime.fromtimestamp(NOW + start_h * 3600, TH).isoformat(),
         "stopsAt": datetime.fromtimestamp(NOW + stop_h * 3600, TH).isoformat()}
    d.update(kw)
    return d


def raw(events, stale=False, fetched=NOW - 30):
    return {"events": events, "stale": stale, "attribution": "attr", "license": "CC-BY 4.0", "fetchedAt": fetched}


def feed_of(fn, clock=None, timeout_s=2.0):
    return LiveFeed(events_fn=fn, clock=clock or Clock(), timeout_s=timeout_s)


def triage(**kw):
    d = {"relevant": True, "type": "accident", "lanesClosed": 1, "durationMin": 30, "severity": 2, "confidence": 0.8, "reasonTh": "รถชน"}
    d.update(kw)
    return d


# ---------- B: live ----------
def test_live_ok_filters_and_drops_sim_factor():
    evs = [ev("1"), ev("2", lon=0.0, lat=0.0), ev("3", stop_h=-1), {"junk": 1}, "x", ev("4", lat="abc")]
    out = feed_of(lambda: raw(evs)).fetch()
    assert out["status"] == "live" and out["stale"] is False
    assert [e["id"] for e in out["events"]] == ["1"]
    assert "simFactor" not in out["events"][0]
    assert out["asOf"].endswith("+07:00") and out["attribution"] == "attr"


def test_live_down_never_fetched_is_unavailable():
    def boom():
        raise ModelError("UPSTREAM_ERROR", "down")
    out = feed_of(boom).fetch()
    assert out["status"] == "unavailable" and out["events"] == [] and out["asOf"] is None and out["attribution"]


def test_live_down_after_success_serves_old_set_as_stale():
    state = {"ok": True}

    def fn():
        if state["ok"]:
            return raw([ev("1")])
        raise OSError("down")
    f = feed_of(fn)
    assert f.fetch()["stale"] is False
    state["ok"] = False
    out = f.fetch()
    assert out["status"] == "live" and out["stale"] is True and len(out["events"]) == 1


def test_live_stale_flag_from_itic_is_passed_on():
    assert feed_of(lambda: raw([ev("1")], stale=True)).fetch()["stale"] is True


@pytest.mark.parametrize("bad", [None, [], "x", {"events": "no"}, {"events": None}, 5])
def test_live_malformed_payload_is_unavailable(bad):
    assert feed_of(lambda: bad).fetch()["status"] == "unavailable"


def test_live_old_set_drops_expired_events():
    clock = Clock()
    state = {"ok": True}

    def fn():
        if state["ok"]:
            return raw([ev("1", stop_h=1)])
        raise OSError
    f = feed_of(fn, clock)
    assert len(f.fetch()["events"]) == 1
    state["ok"] = False
    clock.t += 2 * 3600
    assert f.fetch()["events"] == []


def test_live_timeout_does_not_hang_and_does_not_stack_threads():
    release = threading.Event()
    calls = []

    def slow():
        calls.append(1)
        release.wait(5)
        return raw([ev("1")])
    f = feed_of(slow, timeout_s=0.1)
    assert f.fetch()["status"] == "unavailable"
    assert f.fetch()["status"] == "unavailable"
    assert len(calls) == 1  # ไม่เริ่มเธรดซ้อนขณะรอบก่อนยังค้าง
    release.set()
    f._timeout_s = 2.0
    assert f.fetch()["status"] == "live"


def test_live_module_fetch_uses_itic_events(monkeypatch):
    from tn.modules import itic
    monkeypatch.setattr(live, "_default", None)
    monkeypatch.setattr(itic, "events", lambda *a, **k: raw([ev("9", start_h=-0.5)], fetched=1.0))
    out = live.fetch()
    assert out["status"] == "live"
    monkeypatch.setattr(live, "_default", None)


# ---------- A: IncidentStore ----------
def test_add_pending_and_shape():
    s = IncidentStore(clock=Clock())
    i = s.add(IN_AREA, "รถชนกัน ปิดหนึ่งเลน")
    assert i["id"].startswith("u-") and i["source"] == "user" and i["status"] == "pending_triage"
    assert i["unconfirmed"] is True and i["kind"] is None and i["triage"] is None and i["roadName"] is None
    assert i["lonlat"] == IN_AREA and i["ageS"] == 0 and i["observedAt"].endswith("+07:00")
    assert isinstance(i["labels"], list)
    assert set(i) == {"id", "source", "status", "kind", "lonlat", "textTh", "observedAt", "ageS", "roadName", "unconfirmed", "labels", "triage"}


@pytest.mark.parametrize("ll,code", [([0, 0], "OUT_OF_AREA"), ([100.5], "BAD_REQUEST"), ("x", "BAD_REQUEST"), (None, "BAD_REQUEST"),
                                    ([True, 13.7], "BAD_REQUEST"), ([float("nan"), 13.7], "BAD_REQUEST"), (["100.5", "13.7"], "BAD_REQUEST")])
def test_add_rejects_bad_point(ll, code):
    with pytest.raises(ModelError) as e:
        IncidentStore().add(ll, "x")
    assert e.value.code == code


def test_add_cleans_and_caps_text():
    s = IncidentStore()
    i = s.add(IN_AREA, "a\x00b\x1fc<script>" + "ก" * 1000)
    assert not any(c in i["textTh"] for c in "\x00\x1f<>") and len(i["textTh"]) <= inc_mod.TEXT_CAP
    for empty in ("", "   ", "\x00\x01", None):
        with pytest.raises(ModelError) as e:
            s.add(IN_AREA, empty)
        assert e.value.code == "BAD_REQUEST"


def test_user_report_expires_after_one_hour():
    c = Clock()
    s = IncidentStore(clock=c)
    s.add(IN_AREA, "x")
    c.t += 3599
    assert len(s.merged(None)) == 1
    c.t += 2
    assert s.merged(None) == []


def test_max_user_cap(monkeypatch):
    monkeypatch.setattr(inc_mod, "MAX_USER", 2)
    s = IncidentStore()
    s.add(IN_AREA, "1"); s.add(IN_AREA, "2")
    with pytest.raises(ModelError) as e:
        s.add(IN_AREA, "3")
    assert e.value.code == "RATE_LIMITED"


def test_merged_itic_shape_and_stable_ids():
    c = Clock()
    s = IncidentStore(clock=c)
    feed = {"status": "live", "events": [ev("77", icon="accident")]}
    a = s.merged(feed)[0]
    assert a["id"] == "itic-77" and a["source"] == "itic" and a["status"] == "pending_triage"
    assert a["kind"] == "accident" and a["unconfirmed"] is False and a["triage"] is None and a["roadName"] is None
    assert a["ageS"] == 3600 and a["lonlat"] == [100.5, 13.7] and a["observedAt"].endswith("+07:00")
    assert s.merged(feed)[0]["id"] == "itic-77"


def test_merged_old_itic_kept_with_age_label_and_unknown_kind_label():
    s = IncidentStore(clock=Clock())
    out = s.merged({"events": [ev("1", start_h=-24 * 10), ev("2", icon="fire"), ev("3")]})
    by = {i["id"]: i for i in out}
    assert len(out) == 3
    assert any("วันก่อน" in label for label in by["itic-1"]["labels"])
    assert any("นอกตาราง" in label for label in by["itic-2"]["labels"]) and by["itic-2"]["kind"] == "fire"
    assert by["itic-3"]["labels"] == ["iTIC"]


@pytest.mark.parametrize("bad", [None, {}, [], "x", {"events": None}, {"events": "x"}, {"events": [1, None, {"id": 1}, ev("1", lat="z")]}])
def test_merged_tolerates_malformed_feed(bad):
    s = IncidentStore()
    s.add(IN_AREA, "x")
    assert [i["source"] for i in s.merged(bad)] == ["user"]


def test_triage_flow_and_dismissed_stays_in_merged():
    s = IncidentStore(clock=Clock())
    a, b = s.add(IN_AREA, "a"), s.add(IN_AREA, "b")
    t = s.apply_triage(a["id"], triage())
    assert t["status"] == "triaged" and t["kind"] == "accident" and t["unconfirmed"] is True and t["triage"]["confidence"] == 0.8
    d = s.apply_triage(b["id"], triage(relevant=False, type=None, lanesClosed=None, durationMin=None, severity=None, confidence=0.9))
    assert d["status"] == "dismissed" and d["kind"] is None
    got = {i["id"]: i["status"] for i in s.merged({"events": []})}
    assert got == {a["id"]: "triaged", b["id"]: "dismissed"}


@pytest.mark.parametrize("patch", [{"confidence": 1.5}, {"confidence": -0.1}, {"confidence": "0.5"}, {"confidence": True}, {"type": "fire"},
                                   {"lanesClosed": 7}, {"durationMin": 10}, {"durationMin": 241}, {"severity": 0}, {"severity": 4},
                                   {"relevant": "yes"}, {"lanesClosed": 1.5}])
def test_apply_triage_rejects_out_of_range(patch):
    s = IncidentStore()
    a = s.add(IN_AREA, "a")
    with pytest.raises(ModelError) as e:
        s.apply_triage(a["id"], triage(**patch))
    assert e.value.code == "BAD_REQUEST"
    assert s.merged(None)[0]["status"] == "pending_triage"


def test_apply_triage_unknown_id_and_non_dict():
    s = IncidentStore()
    with pytest.raises(ModelError) as e:
        s.apply_triage("itic-1", triage())
    assert e.value.code == "NOT_FOUND"
    a = s.add(IN_AREA, "a")
    with pytest.raises(ModelError):
        s.apply_triage(a["id"], "no")


def test_routing_returns_empty_for_now_and_city_kw_does_not_load_graph():
    s = IncidentStore(city=object())
    assert s.routing() == []
    assert "tn.city.core" not in sys.modules


def test_store_threadsafe_adds():
    s = IncidentStore()
    ts = [threading.Thread(target=lambda: [s.add(IN_AREA, "x") for _ in range(20)]) for _ in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert len(s.merged(None)) == 200 and len({i["id"] for i in s.merged(None)}) == 200


# ---------- D: HTTP ----------
@pytest.fixture
def client(monkeypatch):
    app = FastAPI()
    app.include_router(routes.router, prefix="/api")
    app.state.model = lambda messages, timeout_s: "{}"
    monkeypatch.setattr(live, "fetch", lambda: {"status": "live", "asOf": "2025-11-29T12:00:00+07:00", "stale": False,
                                                "events": [ev("5")], "attribution": "attr"})
    with TestClient(app) as c:
        c.app_ = app
        yield c


def test_get_incidents_without_graph(client):
    r = client.get("/api/incidents")
    assert r.status_code == 200
    j = r.json()
    assert set(j) == {"incidents", "itic", "attribution"}
    assert j["itic"] == {"status": "live", "asOf": "2025-11-29T12:00:00+07:00", "stale": False} and j["attribution"] == ["attr"]
    assert j["incidents"][0]["id"] == "itic-5"
    assert "tn.city.core" not in sys.modules


def test_get_incidents_when_itic_down(client, monkeypatch):
    monkeypatch.setattr(live, "fetch", LiveFeed(events_fn=lambda: (_ for _ in ()).throw(OSError("down"))).fetch)
    client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "x"})
    j = client.get("/api/incidents").json()
    assert j["itic"]["status"] == "unavailable" and j["itic"]["asOf"] is None
    assert [i["source"] for i in j["incidents"]] == ["user"] and j["attribution"]


def test_post_incident_returns_pending_and_is_listed(client):
    r = client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "รถชนกัน ปิดหนึ่งเลน"})
    assert r.status_code == 200
    i = r.json()["incident"]
    assert i["status"] == "pending_triage" and i["unconfirmed"] is True
    ids = [x["id"] for x in client.get("/api/incidents").json()["incidents"]]
    assert i["id"] in ids


@pytest.mark.parametrize("body,code,status", [
    ({"lonlat": [0, 0], "text": "x"}, "OUT_OF_AREA", 400),
    ({"lonlat": IN_AREA}, "BAD_REQUEST", 400),
    ({"lonlat": IN_AREA, "text": 5}, "BAD_REQUEST", 400),
    ({"lonlat": IN_AREA, "text": "  "}, "BAD_REQUEST", 400),
    ({"lonlat": "x", "text": "x"}, "BAD_REQUEST", 400),
    ([1, 2], "BAD_REQUEST", 400),
])
def test_post_incident_errors(client, body, code, status):
    r = client.post("/api/incidents", json=body)
    assert r.status_code == status
    e = r.json()["error"]
    assert e["code"] == code and e["message"] and any("\u0e00" <= ch <= "\u0e7f" for ch in e["message"])


def test_post_incident_invalid_json(client):
    r = client.post("/api/incidents", content=b"{not json", headers={"Content-Type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "BAD_REQUEST"


def test_state_store_is_shared_and_used(client):
    store = IncidentStore()
    client.app_.state.store = store
    client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "x"})
    assert len(store.merged(None)) == 1


def test_background_triage_applies_result(client, monkeypatch):
    fake = types.ModuleType("tn.triage")
    seen = {}

    def classify(text, model, timeout_s):
        seen.update(text=text, model=model, timeout=timeout_s)
        return triage()
    fake.classify = classify
    monkeypatch.setitem(sys.modules, "tn.triage", fake)
    client.app_.state.model = "M"
    i = client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "รถชน"}).json()["incident"]
    assert i["status"] == "pending_triage"  # ตอบก่อนคัดกรอง
    got = [x for x in client.get("/api/incidents").json()["incidents"] if x["id"] == i["id"]][0]
    assert got["status"] == "triaged" and got["kind"] == "accident"
    assert seen == {"text": "รถชน", "model": "M", "timeout": 20}
    assert "100.5" not in seen["text"]  # ส่งเฉพาะข้อความ ไม่ส่งพิกัด


@pytest.mark.parametrize("result", [None, {"relevant": "bad"}])
def test_background_triage_failure_keeps_pending(client, monkeypatch, result):
    fake = types.ModuleType("tn.triage")
    fake.classify = lambda *a: result
    monkeypatch.setitem(sys.modules, "tn.triage", fake)
    client.app_.state.model = "M"
    i = client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "x"}).json()["incident"]
    got = [x for x in client.get("/api/incidents").json()["incidents"] if x["id"] == i["id"]][0]
    assert got["status"] == "pending_triage"


def test_background_triage_missing_module_is_harmless(client, monkeypatch):
    monkeypatch.setitem(sys.modules, "tn.triage", None)  # import ล้มเหลว
    r = client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "x"})
    assert r.status_code == 200 and r.json()["incident"]["status"] == "pending_triage"


@pytest.mark.parametrize("body,code", [({"lonlat": [0, 0], "text": "x"}, "OUT_OF_AREA"), ({"lonlat": "x", "text": "x"}, "BAD_REQUEST"),
                                       ({"lonlat": IN_AREA, "text": "  "}, "BAD_REQUEST")])
def test_post_bad_request_checked_before_model(client, body, code):
    client.app_.state.model = None
    r = client.post("/api/incidents", json=body)
    assert r.status_code == 400 and r.json()["error"]["code"] == code


def test_itic_carbreakdown_maps_to_brokendown():
    out = IncidentStore(clock=Clock()).merged({"events": [ev("1", icon="carbreakdown")]})[0]
    assert out["kind"] == "brokendown" and out["labels"] == ["iTIC"]


def test_post_without_model_is_ai_unavailable_and_stores_nothing(client):
    client.app_.state.model = None
    r = client.post("/api/incidents", json={"lonlat": IN_AREA, "text": "x"})
    assert r.status_code == 503 and r.json()["error"]["code"] == "AI_UNAVAILABLE"
    assert [i for i in client.get("/api/incidents").json()["incidents"] if i["source"] == "user"] == []


def test_error_response_shape_and_status_table():
    r = routes.error_response("OUT_OF_AREA", "ข")
    assert r.status_code == 400 and r.body == '{"error":{"code":"OUT_OF_AREA","message":"ข"}}'.encode()
    for code, st in {"BAD_POINT": 400, "BAD_REQUEST": 400, "OUT_OF_AREA": 400, "NO_ROAD_NEARBY": 404, "NO_ROUTE": 404,
                     "UNKNOWN_SEGMENT": 404, "MAP_NOT_BUILT": 503, "NOT_FOUND": 404, "STALE": 409, "RATE_LIMITED": 429,
                     "PIN_REQUIRED": 401, "PIN_INVALID": 401, "AI_UNAVAILABLE": 503, "INTERNAL": 500}.items():
        assert routes.STATUS[code] == st


def test_city_of_prefers_app_state_city():
    app = FastAPI()
    app.state.city = "CITY"
    req = types.SimpleNamespace(app=app)
    assert routes.city_of(req) == "CITY"
