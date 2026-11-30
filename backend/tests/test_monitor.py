import json
import time

from fastapi.testclient import TestClient

from tn.allocator import AIPlanner, ModelBudget
from tn.api import create_app
from tn.distribution import Distributor
from tn.jobs import JobQueue
from tn.llm import LLMError
from tn.monitor import Monitor
from tn.trips import TripStore

# Test doubles only. Nothing here is product data.
A = [100.5340, 13.7460]
B = [100.5383, 13.7649]


def line(*pts):
    return {"type": "LineString", "coordinates": [list(p) for p in pts]}


class FakeCity:
    def alternatives(self, frm, to, k=4, incidents=None):
        return [
            {"id": "r1", "geometry": line(frm, (100.536, 13.755), to), "distanceM": 2500, "freeFlowS": 420,
             "roadNames": ["พญาไท"], "overlapPct": 0, "segmentIds": [1, 2]},
            {"id": "r2", "geometry": line(frm, (100.540, 13.755), to), "distanceM": 2800, "freeFlowS": 460,
             "roadNames": ["ราชวิถี"], "overlapPct": 10, "segmentIds": [3, 4]},
        ][:k]


class FakeContext:
    def __init__(self):
        self.fingerprint = "fp1"
        self.evidence = []

    def collect(self, candidates):
        return {"evidence": self.evidence, "perCandidate": {}, "sources": [], "fingerprint": self.fingerprint}


class Model:
    def __init__(self):
        self.shares = (100, 0)
        self.error = None
        self.calls = 0

    def __call__(self, messages, timeout_s):
        self.calls += 1
        if self.error:
            raise self.error
        refs = [e["ref"] for e in json.loads(messages[1]["content"][6:-7])["evidence"]]
        return json.dumps({"candidates": [
            {"id": "r1", "delayFactor": 1.0, "share": self.shares[0], "reasonTh": "เส้นหลัก", "evidenceIds": []},
            {"id": "r2", "delayFactor": 1.0, "share": self.shares[1], "reasonTh": "เลี่ยงเหตุบนพญาไท",
             "evidenceIds": refs[:1]},
        ], "summaryTh": "สรุป"}, ensure_ascii=False)


def setup():
    now = [1_000_000.0]
    model, ctx, trips = Model(), FakeContext(), TripStore()
    planner = AIPlanner(FakeCity(), trips, Distributor(ctx, model), clock=lambda: now[0], budget=ModelBudget(100, 2))
    monitor = Monitor(planner)
    app = create_app(city=FakeCity(), planner=planner, trips=trips, jobs=JobQueue(), trips_per_minute=1000)
    return TestClient(app, raise_server_exceptions=False), planner, monitor, model, ctx, now


def wait_job(c, jid):
    for _ in range(500):
        j = c.get(f"/api/jobs/{jid}").json()
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.01)
    raise AssertionError("job stuck")


def new_trip(c):
    return wait_job(c, c.post("/api/trips", json={"from": A, "to": B}).json()["jobId"])["tripId"]


def incident_on_r1(model, ctx):
    ctx.fingerprint = "fp2"
    ctx.evidence = [{"id": "itic:1", "kind": "incident", "textTh": "อุบัติเหตุบนพญาไท", "ageS": 60,
                     "source": "iTIC", "labels": ["LIVE"], "unconfirmed": False}]
    model.shares = (0, 100)


def test_evidence_change_redecides_and_suggests_then_accept():
    c, planner, monitor, model, ctx, now = setup()
    tid = new_trip(c)
    assert c.get(f"/api/trips/{tid}").json()["trip"]["route"]["id"] == "r1"
    assert monitor.tick() == []  # nothing changed
    incident_on_r1(model, ctx)
    now[0] += 31
    assert monitor.tick() == [(planner.corridors()[0].id, "evidence")]
    assert model.calls == 2
    body = c.get(f"/api/trips/{tid}").json()
    s = body["trip"]["suggestion"]
    assert s["route"]["id"] == "r2"
    assert s["policyId"] == planner.corridors()[0].policy["id"] != body["trip"]["policyId"]
    assert s["reasonTh"] == "เลี่ยงเหตุบนพญาไท"
    assert s["savedS"] == 420 - 460  # may be negative; the web must not call it "saved"
    # trip unchanged until accepted
    assert body["trip"]["route"]["id"] == "r1"
    assert planner.load_fn([1]) == {"user": 1, "simulated": 0}
    accepted = c.post(f"/api/trips/{tid}/accept-suggestion").json()["trip"]
    assert accepted["route"]["id"] == "r2" and accepted["suggestion"] is None
    assert planner.load_fn([1]) == {"user": 0, "simulated": 0}
    assert planner.load_fn([3]) == {"user": 1, "simulated": 0}


def test_dismiss_keeps_route():
    c, planner, monitor, model, ctx, now = setup()
    tid = new_trip(c)
    incident_on_r1(model, ctx)
    now[0] += 31
    monitor.tick()
    t = c.post(f"/api/trips/{tid}/dismiss-suggestion").json()["trip"]
    assert t["suggestion"] is None and t["route"]["id"] == "r1"


def test_stale_suggestion():
    c, planner, monitor, model, ctx, now = setup()
    tid = new_trip(c)
    incident_on_r1(model, ctx)
    now[0] += 31
    monitor.tick()
    now[0] += 400  # policy expired
    r = c.post(f"/api/trips/{tid}/accept-suggestion")
    assert r.status_code == 409 and r.json()["error"]["code"] == "STALE"


def test_min_gap_between_decisions():
    c, planner, monitor, model, ctx, now = setup()
    new_trip(c)
    incident_on_r1(model, ctx)
    now[0] += 10
    assert monitor.tick() == []  # within 30 s of the decision
    now[0] += 25
    assert len(monitor.tick()) == 1
    ctx.fingerprint = "fp3"
    now[0] += 5
    assert monitor.tick() == []
    assert model.calls == 2


def test_expired_policy_redecides():
    c, planner, monitor, model, ctx, now = setup()
    new_trip(c)
    now[0] += 301
    assert monitor.tick()[0][1] == "expired"


def test_load_change_redecides():
    c, planner, monitor, model, ctx, now = setup()
    new_trip(c)
    wait_job(c, c.post("/api/testload", json={"from": A, "to": B, "count": 10}).json()["jobId"])
    now[0] += 31
    assert monitor.tick()[0][1] == "load"


def test_simulated_trips_get_no_suggestion():
    c, planner, monitor, model, ctx, now = setup()
    wait_job(c, c.post("/api/testload", json={"from": A, "to": B, "count": 3}).json()["jobId"])
    incident_on_r1(model, ctx)
    now[0] += 31
    monitor.tick()
    assert all(t.suggestion is None for t in planner.trips.active())


def test_resume_redecides_for_corridors_with_trips():
    c, planner, monitor, model, ctx, now = setup()
    tid = new_trip(c)
    c.post("/api/distribution/enabled", json={"enabled": False})
    assert monitor.tick() == []  # stopped: nothing
    during = new_trip(c)  # made while stopped: fastest, no corridor yet
    assert c.get(f"/api/trips/{during}").json()["trip"]["distributed"] is False
    c.post("/api/distribution/enabled", json={"enabled": True})
    now[0] += 31
    assert monitor.tick() == [(planner.corridors()[0].id, "resume")]
    assert model.calls == 2
    assert planner.corridors()[0].policy["trigger"] == "resume"


def test_ai_down_backs_off():
    c, planner, monitor, model, ctx, now = setup()
    new_trip(c)
    model.error = LLMError("AI_SERVER", "HTTP 502")
    now[0] += 301
    assert monitor.tick() == []
    calls = model.calls
    now[0] += 31
    monitor.tick()
    assert model.calls == calls  # waiting FAIL_BACKOFF_S
    now[0] += 120
    monitor.tick()
    assert model.calls == calls + 1


def test_thread_start_stop():
    c, planner, monitor, model, ctx, now = setup()
    m = Monitor(planner, interval_s=0.01).start()
    time.sleep(0.05)
    m.stop()
