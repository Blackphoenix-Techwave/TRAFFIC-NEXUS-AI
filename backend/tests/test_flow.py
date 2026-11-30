"""Full loop through the HTTP API with test doubles for city, context and model:
request -> AI policy -> several users spread -> operator view -> evidence changes -> monitor re-decides
-> suggestion -> accept -> arrive -> load released. Plus eval.py behaviour without a real model.
"""
import json
import time

from fastapi.testclient import TestClient

import eval as tn_eval
from tn.allocator import AIPlanner, ModelBudget
from tn.api import create_app
from tn.distribution import Distributor
from tn.jobs import JobQueue
from tn.monitor import Monitor
from tn.trips import TripStore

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
        self.evidence, self.per, self.fingerprint = [], {}, "fp1"

    def collect(self, candidates):
        return {"evidence": self.evidence, "perCandidate": self.per,
                "sources": [{"kind": "incident", "status": "ok"}], "fingerprint": self.fingerprint}


class ScriptedModel:
    """Test double: reads the payload and answers in the contract shape."""

    def __init__(self):
        self.calls = 0

    def __call__(self, messages, timeout_s):
        self.calls += 1
        data = json.loads(messages[1]["content"][6:-7])
        closed = any("ปิด" in e["text"] for e in data["evidence"])
        refs = [e["ref"] for e in data["evidence"]]
        s1, s2 = (0, 100) if closed else (60, 40)
        return json.dumps({"candidates": [
            {"id": "r1", "delayFactor": 2.0 if closed else 1.0, "share": s1,
             "reasonTh": "มีการปิดถนนบนพญาไท" if closed else "เส้นหลัก", "evidenceIds": refs[:1]},
            {"id": "r2", "delayFactor": 1.0, "share": s2, "reasonTh": "เลี่ยงพญาไท" if closed else "เส้นรอง",
             "evidenceIds": []},
        ], "summaryTh": "ปรับตามเหตุ" if closed else "กระจายสองเส้น"}, ensure_ascii=False)


def wait_job(c, jid):
    for _ in range(500):
        j = c.get(f"/api/jobs/{jid}").json()
        if j["status"] in ("done", "failed"):
            return j
        time.sleep(0.01)
    raise AssertionError("job stuck")


def test_full_loop():
    now = [2_000_000.0]
    model, ctx, trips = ScriptedModel(), FakeContext(), TripStore()
    planner = AIPlanner(FakeCity(), trips, Distributor(ctx, model), clock=lambda: now[0], budget=ModelBudget(100, 2))
    monitor = Monitor(planner)
    c = TestClient(create_app(city=FakeCity(), planner=planner, trips=trips, jobs=JobQueue(), trips_per_minute=1000))

    # 1. first user: AI decides
    job = wait_job(c, c.post("/api/trips", json={"from": A, "to": B}).json()["jobId"])
    assert job["status"] == "done" and job["mode"] == "ai"
    me = job["tripId"]

    # 2. more users share the policy: assigned at once, spread 60/40, one model call
    others = [c.post("/api/trips", json={"from": A, "to": B}).json()["trip"] for _ in range(9)]
    routes = [c.get(f"/api/trips/{me}").json()["trip"]["route"]["id"]] + [t["route"]["id"] for t in others]
    assert routes.count("r1") == 6 and routes.count("r2") == 4
    assert model.calls == 1

    # 3. operator sees target vs assigned, no positions
    view = c.get("/api/distribution").json()
    [cor] = view["corridors"]
    assert {x["id"]: (x["appliedShare"], x["assigned"]["user"]) for x in cor["candidates"]} == {"r1": (60, 6), "r2": (40, 4)}

    # 4. a confirmed closure on r1 appears; the monitor re-decides after the gap
    ctx.evidence = [{"id": "itic:5", "kind": "incident", "textTh": "ปิดการจราจรถนนพญาไท", "ageS": 30, "source": "iTIC",
                     "labels": ["LIVE", "ROAD_CLOSED"], "unconfirmed": False}]
    ctx.per = {"r1": ["itic:5"]}
    ctx.fingerprint = "fp2"
    now[0] += 31
    assert monitor.tick()[0][1] == "evidence"
    assert model.calls == 2
    view = c.get("/api/distribution").json()["corridors"][0]
    assert {x["id"]: x["appliedShare"] for x in view["candidates"]} == {"r1": 0, "r2": 100}

    # 5. users on r1 get a suggestion; accept it
    on_r1 = [t for t in trips.active() if t.route["id"] == "r1"]
    assert on_r1 and all(t.suggestion and t.suggestion["route"]["id"] == "r2" for t in on_r1)
    tid = on_r1[0].id
    accepted = c.post(f"/api/trips/{tid}/accept-suggestion").json()["trip"]
    assert accepted["route"]["id"] == "r2"

    # 6. arrive: load released
    before = planner.load_fn([3, 4])["user"]
    c.post(f"/api/trips/{tid}/arrive")
    assert planner.load_fn([3, 4])["user"] == before - 1


def test_eval_refuses_without_model(monkeypatch, capsys):
    monkeypatch.delenv("TN_AI_BASE_URL", raising=False)
    monkeypatch.delenv("TN_AI_MODEL", raising=False)
    assert tn_eval.main([]) == 2
    assert "ยังไม่ได้ตั้งค่าโมเดล" in capsys.readouterr().err


def test_eval_cases_run_and_check():
    """Eval logic with a scripted model (test only): closed_road must pass because bounds zero r1."""
    class Naive:
        def __call__(self, messages, timeout_s):
            ids = [x["id"] for x in json.loads(messages[1]["content"][6:-7])["candidates"]]
            return json.dumps({"candidates": [
                {"id": i, "delayFactor": 2.0, "share": s, "reasonTh": "ทดสอบ", "evidenceIds": []}
                for i, s in zip(ids, (34, 33, 33))], "summaryTh": "ทดสอบ"})

    results = tn_eval.evaluate(Naive(), only=["closed_road", "no_evidence"])
    by = {r["case"]: r for r in results}
    assert by["closed_road"]["result"] == "PASS"
    assert by["closed_road"]["appliedShares"]["r1"] == 0
    assert by["no_evidence"]["result"] == "PASS"
    table = tn_eval.markdown(results, "scripted")
    assert "| 1 | closed_road | PASS |" in table and "EVAL_FIXTURE" in table
