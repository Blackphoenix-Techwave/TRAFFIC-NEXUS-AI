import json
import threading
import time

import pytest
from fastapi.testclient import TestClient

from tn.allocator import AIPlanner, Ledger, ModelBudget, apply_bounds, trim_line
from tn.api import create_app
from tn.distribution import Distributor
from tn.jobs import JobQueue
from tn.llm import LLMError
from tn.trips import TripStore

# Test doubles only. Nothing here is product data.
A = (100.5340, 13.7460)
B = (100.5383, 13.7649)
A_NEAR = (100.5354, 13.7460)  # ~150 m from A


def line(*pts):
    return {"type": "LineString", "coordinates": [list(p) for p in pts]}


class FakeCity:
    def __init__(self, n=3):
        self.n = n

    def alternatives(self, frm, to, k=4, incidents=None):
        routes = [
            {"id": "r1", "geometry": line(frm, (100.536, 13.755), to), "distanceM": 2500, "freeFlowS": 420,
             "roadNames": ["พญาไท"], "overlapPct": 0, "segmentIds": [1, 2]},
            {"id": "r2", "geometry": line(frm, (100.540, 13.755), to), "distanceM": 2800, "freeFlowS": 460,
             "roadNames": ["ราชวิถี"], "overlapPct": 10, "segmentIds": [3, 4]},
            {"id": "r3", "geometry": line(frm, (100.545, 13.755), to), "distanceM": 3000, "freeFlowS": 500,
             "roadNames": ["วิภาวดี"], "overlapPct": 5, "segmentIds": [5]},
        ]
        return routes[: min(k, self.n)]


class FakeContext:
    def __init__(self, evidence=None, per=None):
        self.evidence = evidence or []
        self.per = per or {}

    def collect(self, candidates):
        return {"evidence": self.evidence, "perCandidate": self.per,
                "sources": [{"kind": "incident", "status": "ok"}], "fingerprint": "fp"}


class Model:
    def __init__(self, shares=(50, 30, 20), factors=(1.0, 1.0, 1.0), error=None, gate=None):
        self.shares, self.factors, self.error, self.gate = shares, factors, error, gate
        self.calls = 0

    def __call__(self, messages, timeout_s):
        self.calls += 1
        if self.gate:
            self.gate.wait(5)
        if self.error:
            raise self.error
        ids = [c["id"] for c in json.loads(messages[1]["content"][6:-7])["candidates"]]
        return json.dumps({"candidates": [
            {"id": i, "delayFactor": f, "share": s, "reasonTh": f"เหตุผลของ {i}", "evidenceIds": []}
            for i, s, f in zip(ids, self.shares, self.factors)], "summaryTh": "กระจายตามหลักฐาน"}, ensure_ascii=False)


def setup(model=None, context=None, n=3, **kw):
    trips = TripStore()
    planner = AIPlanner(FakeCity(n), trips, Distributor(context or FakeContext(), model or Model()),
                        budget=ModelBudget(10, 2), **kw)
    jobs = JobQueue()
    app = create_app(city=FakeCity(n), planner=planner, trips=trips, jobs=jobs, trips_per_minute=1000)
    return TestClient(app, raise_server_exceptions=False), planner, trips


def wait_job(c, jid, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        j = c.get(f"/api/jobs/{jid}").json()
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.02)
    raise AssertionError("job stuck")


# ---------------------------------------------------------------- bounds

CANDS = [{"id": "r1", "freeFlowS": 600}, {"id": "r2", "freeFlowS": 600}, {"id": "r3", "freeFlowS": 600}]


def dec(*rows):
    return [{"id": i, "delayFactor": f, "share": s, "evidenceIds": list(ev)} for i, f, s, ev in rows]


def test_bounds_25_percent_rule():
    rows, notes = apply_bounds(CANDS, dec(("r1", 1.0, 40, ()), ("r2", 1.2, 40, ()), ("r3", 1.3, 20, ())), {})
    got = {r["id"]: r["appliedShare"] for r in rows}
    assert got["r3"] == 0 and sum(got.values()) == 100
    assert got == {"r1": 50, "r2": 50, "r3": 0}
    assert any("25%" in n for n in notes)
    assert rows[2]["estimatedS"] == 780


def test_bounds_closed_road_from_confirmed_incident():
    ctx = {"evidence": [{"id": "x", "labels": ["ROAD_CLOSED"], "unconfirmed": False}], "perCandidate": {"r1": ["x"]}}
    rows, notes = apply_bounds(CANDS, dec(("r1", 1.0, 60, ()), ("r2", 1.0, 30, ()), ("r3", 1.0, 10, ())), ctx)
    got = {r["id"]: r["appliedShare"] for r in rows}
    assert got["r1"] == 0 and got == {"r1": 0, "r2": 75, "r3": 25}
    assert any("ถนนที่ปิด" in n for n in notes)


def test_unconfirmed_closure_does_not_close():
    ctx = {"evidence": [{"id": "x", "labels": ["ROAD_CLOSED"], "unconfirmed": True}], "perCandidate": {"r1": ["x"]}}
    rows, _ = apply_bounds(CANDS, dec(("r1", 1.0, 60, ()), ("r2", 1.0, 30, ()), ("r3", 1.0, 10, ())), ctx)
    assert rows[0]["appliedShare"] == 60


def test_unconfirmed_only_caps_delay_factor():
    ctx = {"evidence": [{"id": "rep", "unconfirmed": True}, {"id": "ok", "unconfirmed": False}]}
    rows, notes = apply_bounds(CANDS, dec(("r1", 2.5, 0, ("rep",)), ("r2", 2.5, 50, ("ok",)), ("r3", 1.0, 50, ())), ctx)
    assert rows[0]["delayFactor"] == 1.5
    assert rows[1]["delayFactor"] == 2.5
    assert any("ยังไม่ยืนยัน" in n for n in notes)


def test_all_share_on_cut_routes_goes_to_best_usable():
    rows, notes = apply_bounds(CANDS, dec(("r1", 1.0, 0, ()), ("r2", 2.0, 100, ()), ("r3", 2.0, 0, ())), {})
    assert {r["id"]: r["appliedShare"] for r in rows} == {"r1": 100, "r2": 0, "r3": 0}
    assert any("100%" in n for n in notes)


# ---------------------------------------------------------------- flow


def test_100_requests_follow_shares_with_one_model_call():
    model = Model(shares=(50, 30, 20))
    c, planner, trips = setup(model)
    job = wait_job(c, c.post("/api/testload", json={"from": list(A), "to": list(B), "count": 100}).json()["jobId"])
    assert job["status"] == "done", job
    assert model.calls == 1
    view = c.get("/api/distribution").json()
    [cor] = view["corridors"]
    assigned = {x["id"]: x["assigned"]["simulated"] for x in cor["candidates"]}
    assert assigned == {"r1": 50, "r2": 30, "r3": 20}
    assert all("SIMULATED" in t.labels for t in trips.active())


def test_user_request_gets_ai_route_then_policy_reuse():
    model = Model()
    c, planner, _ = setup(model)
    job = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert job["mode"] == "ai" and job["policyId"]
    assert [t["step"] for t in job["trace"]] == ["context", "ai", "bounds", "assign"]
    body = c.get(f"/api/trips/{job['tripId']}").json()
    assert body["trip"]["distributed"] is True
    assert body["policy"]["by"] == "ai"
    assert "segmentIds" not in json.dumps(body["policy"])
    # nearby origin, same corridor: assigned at once from the same policy
    second = c.post("/api/trips", json={"from": list(A_NEAR), "to": list(B)}).json()
    assert "trip" in second and second["trip"]["policyId"] == job["policyId"]
    assert model.calls == 1


def test_concurrent_requests_one_decision():
    gate = threading.Event()
    model = Model(gate=gate)
    c, planner, _ = setup(model)
    ids = [c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"] for _ in range(5)]
    time.sleep(0.2)
    gate.set()
    jobs = [wait_job(c, j) for j in ids]
    assert all(j["status"] == "done" for j in jobs)
    assert model.calls == 1


def test_ai_down_is_not_distributed():
    c, planner, _ = setup(Model(error=LLMError("AI_SERVER", "HTTP 502")))
    job = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    trip = c.get(f"/api/trips/{job['tripId']}").json()["trip"]
    assert trip["distributed"] is False and trip["policyId"] is None
    assert "ไม่ได้กระจาย" in trip["reasonTh"]
    assert job["mode"] == "fastest"


def test_stop_during_decision_discards_result():
    gate = threading.Event()
    model = Model(gate=gate)
    c, planner, _ = setup(model)
    jid = c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"]
    time.sleep(0.1)
    assert c.post("/api/distribution/enabled", json={"enabled": False}).json() == {"enabled": False}
    gate.set()
    job = wait_job(c, jid)
    trip = c.get(f"/api/trips/{job['tripId']}").json()["trip"]
    assert trip["distributed"] is False
    assert all(x["policyId"] is None for x in c.get("/api/distribution").json()["corridors"])
    # while stopped no model calls; trips still get the fastest route
    job2 = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert job2["mode"] == "fastest" and model.calls == 1
    assert c.get("/api/config").json()["distributionEnabled"] is False


def test_model_budget_exhausted_falls_back():
    model = Model()
    c, planner, _ = setup(model)
    planner.budget = ModelBudget(0, 1)
    job = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert job["mode"] == "fastest" and model.calls == 0


def test_policy_expires_and_redecides():
    now = [1_000_000.0]
    model = Model()
    c, planner, _ = setup(model, clock=lambda: now[0])
    wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    now[0] += 301
    r = c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()
    assert "jobId" in r
    wait_job(c, r["jobId"])
    assert model.calls == 2


def test_ledger_release_and_load_fn():
    c, planner, trips = setup(Model(shares=(100, 0, 0)))
    job = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert planner.load_fn([1, 2]) == {"user": 1, "simulated": 0}
    c.post(f"/api/trips/{job['tripId']}/arrive")
    assert planner.load_fn([1, 2]) == {"user": 0, "simulated": 0}


def test_testload_delete_releases_load():
    c, planner, trips = setup(Model(shares=(100, 0, 0)))
    wait_job(c, c.post("/api/testload", json={"from": list(A), "to": list(B), "count": 5}).json()["jobId"])
    assert planner.load_fn([1]) == {"user": 0, "simulated": 5}
    assert c.delete("/api/testload").json() == {"removed": 5}
    assert planner.load_fn([1]) == {"user": 0, "simulated": 0}


@pytest.mark.parametrize("body", [{"from": list(A), "to": list(B), "count": 0},
                                  {"from": list(A), "to": list(B), "count": 101},
                                  {"from": list(A), "to": list(B)}])
def test_testload_validation(body):
    c, _, _ = setup()
    assert c.post("/api/testload", json=body).json()["error"]["code"] == "BAD_REQUEST"


def test_distribution_view_has_no_positions():
    c, planner, _ = setup()
    wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    text = c.get("/api/distribution").text
    assert "100.534," not in text and "13.746]" not in text  # trimmed ends: no origin
    assert "100.5383" not in text and "13.7649" not in text  # no destination
    assert "segmentIds" not in text


def test_operator_pin(monkeypatch):
    monkeypatch.setenv("TN_OPERATOR_PIN", "4321")
    c, _, _ = setup()
    assert c.get("/api/distribution").json()["error"]["code"] == "PIN_REQUIRED"
    assert c.get("/api/distribution", headers={"x-operator-pin": "0000"}).json()["error"]["code"] == "PIN_INVALID"
    assert c.get("/api/distribution", headers={"x-operator-pin": "4321"}).status_code == 200
    assert c.delete("/api/testload").json()["error"]["code"] == "PIN_REQUIRED"


def test_refresh_corridor():
    model = Model()
    c, planner, _ = setup(model)
    wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    cid = c.get("/api/distribution").json()["corridors"][0]["id"]
    job = wait_job(c, c.post(f"/api/distribution/corridors/{cid}/refresh").json()["jobId"])
    assert job["status"] == "done" and model.calls == 2
    assert c.get("/api/distribution").json()["corridors"][0]["trigger"] == "operator"
    assert c.post("/api/distribution/corridors/nope/refresh").json()["error"]["code"] == "NOT_FOUND"


def test_trim_line():
    pts = [[100.50, 13.70], [100.51, 13.70], [100.52, 13.70]]
    out = trim_line(pts, 250)
    assert out[0][0] > 100.50 and out[-1][0] < 100.52
    assert trim_line([[100.5, 13.7], [100.5001, 13.7]], 250) == []


def test_routing_model_error_becomes_thai_job_error():
    from tn.schema import ModelError

    class FarCity(FakeCity):
        def alternatives(self, frm, to, k=4, incidents=None):
            raise ModelError("NO_ROAD_NEARBY", "ไม่พบถนนใกล้ต้นทางภายใน 500 เมตร")

    trips = TripStore()
    planner = AIPlanner(FarCity(), trips, Distributor(FakeContext(), Model()), budget=ModelBudget(10, 2))
    c = TestClient(create_app(city=FarCity(), planner=planner, trips=trips, jobs=JobQueue(), trips_per_minute=1000))
    job = wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert job["status"] == "failed"
    assert job["error"] == {"code": "NO_ROAD_NEARBY", "message": "ไม่พบถนนใกล้ต้นทางภายใน 500 เมตร"}


def test_closures_passed_to_routing_and_closed_route_gets_zero():
    seen = []

    class ClosingCity(FakeCity):
        def alternatives(self, frm, to, k=4, incidents=None):
            seen.append(incidents)
            routes = super().alternatives(frm, to, k)
            if incidents:
                routes[0]["closedSegmentIds"] = ["s1"]
            return routes

    model = Model(shares=(50, 30, 20))
    trips = TripStore()
    planner = AIPlanner(ClosingCity(), trips, Distributor(FakeContext(), model), budget=ModelBudget(10, 2),
                        closures_fn=lambda: ["s1"])
    c = TestClient(create_app(city=ClosingCity(), planner=planner, trips=trips, jobs=JobQueue(), trips_per_minute=1000))
    wait_job(c, c.post("/api/trips", json={"from": list(A), "to": list(B)}).json()["jobId"])
    assert seen and seen[0] == ["s1"]
    shares = {x["id"]: x["appliedShare"] for x in c.get("/api/distribution").json()["corridors"][0]["candidates"]}
    assert shares["r1"] == 0 and sum(shares.values()) == 100


def test_unknown_closure_segment_retries_without_closures():
    from tn.allocator import find_routes
    from tn.schema import ModelError

    class Strict(FakeCity):
        def alternatives(self, frm, to, k=4, incidents=None):
            if incidents:
                raise ModelError("UNKNOWN_SEGMENT", "ไม่รู้จักรหัสช่วงถนนที่ปิด")
            return super().alternatives(frm, to, k)

    assert find_routes(Strict(), A, B, 2, ["zzz"])[0]["id"] == "r1"


def test_default_app_wires_real_sources(monkeypatch):
    import tn.api as api_mod
    from tn.context import ContextService

    for k in ("TN_AI_BASE_URL", "TN_AI_MODEL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(api_mod, "_load_city", lambda: None)
    app = api_mod.default_app()
    planner = app.state.planner
    assert isinstance(planner.distributor.context, ContextService)
    assert app.state.store is not None and planner.closures_fn == app.state.store.routing
    r = TestClient(app).get("/api/config").json()
    assert r["cityAvailable"] is False


def test_load_city_survives_map_not_built(monkeypatch):
    # patch the lazy attribute on tn.city; importing tn.city.core here would break BE tests that check it stays unloaded
    import tn.city
    import tn.api as api_mod
    from tn.schema import ModelError

    def boom():
        raise ModelError("MAP_NOT_BUILT", "ยังไม่ได้สร้างกราฟ")

    monkeypatch.setitem(vars(tn.city), "get_city", boom)  # setattr would call the lazy __getattr__ first
    assert api_mod._load_city() is None


def test_ledger_counts_distinct_trips():
    led = Ledger()
    led.register("a", "user", [1, 2])
    led.register("b", "simulated", [2, 3])
    assert led.load([2]) == {"user": 1, "simulated": 1}
    assert led.load([1, 2]) == {"user": 1, "simulated": 1}
    led.register("a", "user", [9])
    assert led.load([1]) == {"user": 0, "simulated": 0}
