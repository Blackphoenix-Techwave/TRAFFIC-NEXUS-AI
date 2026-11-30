import logging
import time

import pytest
from fastapi.testclient import TestClient

from tn.api import create_app
from tn.jobs import JobError
from tn.trips import TripStore, ttl_for

SIAM = [100.5340, 13.7460]
VICTORY = [100.5383, 13.7649]
CHIANG_MAI = [98.9853, 18.7883]


class FakeCity:
    """Test double only: one straight route between the two points."""

    def __init__(self, routes=True):
        self.routes = routes
        self.calls = 0

    def alternatives(self, frm, to, k=4, incidents=None):
        self.calls += 1
        if not self.routes:
            return []
        return [{"id": "r1", "geometry": {"type": "LineString", "coordinates": [list(frm), list(to)]},
                 "distanceM": 2500, "freeFlowS": 420, "roadNames": ["พญาไท"], "overlapPct": 0,
                 "segmentIds": [1, 2, 3]}]


def client(**kw):
    return TestClient(create_app(**kw), raise_server_exceptions=False)


def wait_job(c, job_id, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        job = c.get(f"/api/jobs/{job_id}").json()
        if job["status"] in ("done", "failed"):
            return job
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def test_config_shape(monkeypatch):
    monkeypatch.delenv("TN_AI_BASE_URL", raising=False)
    monkeypatch.delenv("TN_OPERATOR_PIN", raising=False)
    body = client().get("/api/config").json()
    assert body["serviceArea"] == [100.32, 13.49, 100.94, 13.96]
    assert body["ai"]["configured"] is False
    assert body["distributionEnabled"] is False
    assert body["operatorPinRequired"] is False
    assert any("OpenStreetMap" in a["name"] for a in body["attribution"])


@pytest.mark.parametrize("payload", [
    {},
    {"from": SIAM},
    {"from": [100.5], "to": VICTORY},
    {"from": ["x", 13.7], "to": VICTORY},
    '{"from":[NaN,13.7],"to":[100.5383,13.7649]}',
    {"from": SIAM, "to": VICTORY, "extra": 1},
])
def test_bad_input_is_400_and_does_not_echo(payload):
    if isinstance(payload, str):
        r = client().post("/api/trips", content=payload, headers={"content-type": "application/json"})
    else:
        r = client().post("/api/trips", json=payload)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "BAD_REQUEST"
    assert "100.5" not in r.text and "13.7" not in r.text


def test_out_of_area():
    r = client(city=FakeCity()).post("/api/trips", json={"from": SIAM, "to": CHIANG_MAI})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "OUT_OF_AREA"


def test_trip_without_planner_is_fastest_and_not_distributed():
    city = FakeCity()
    c = client(city=city)
    r = c.post("/api/trips", json={"from": SIAM, "to": VICTORY})
    assert r.status_code == 200
    job = wait_job(c, r.json()["jobId"])
    assert job["status"] == "done", job
    assert job["mode"] == "fastest"
    trip = c.get(f"/api/trips/{job['tripId']}").json()
    assert trip["policy"] is None
    assert trip["trip"]["distributed"] is False
    assert trip["trip"]["status"] == "active"
    assert trip["trip"]["reasonTh"]
    assert "from" not in trip["trip"] and "to" not in trip["trip"]


def test_job_reports_missing_city():
    c = client(city=None)
    job = wait_job(c, c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).json()["jobId"])
    assert job["status"] == "failed"
    assert job["error"]["code"] == "CITY_UNAVAILABLE"


def test_job_reports_no_route():
    c = client(city=FakeCity(routes=False))
    job = wait_job(c, c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).json()["jobId"])
    assert job["error"]["code"] == "NO_ROUTE"


def test_trip_actions():
    c = client(city=FakeCity())
    job = wait_job(c, c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).json()["jobId"])
    tid = job["tripId"]
    r = c.post(f"/api/trips/{tid}/accept-suggestion")
    assert r.status_code == 404
    assert c.post(f"/api/trips/{tid}/arrive").json()["trip"]["status"] == "arrived"
    r = c.post(f"/api/trips/{tid}/cancel")
    assert r.status_code == 409 and r.json()["error"]["code"] == "STALE"


def test_unknown_ids_are_404():
    c = client()
    assert c.get("/api/trips/nope").json()["error"]["code"] == "NOT_FOUND"
    assert c.get("/api/jobs/nope").json()["error"]["code"] == "NOT_FOUND"
    assert c.get("/api/does-not-exist").status_code == 404


def test_planner_fast_path_returns_trip():
    trips = TripStore()

    class Ready:
        enabled = True

        def assign_now(self, frm, to, source):
            return trips.create(source=source, route={"id": "r2", "freeFlowS": 600}, distributed=True,
                                policy_id="p1", reason_th="เหตุผล", labels=[], frm=frm, to=to)

        def decide(self, *a):
            raise AssertionError("must not call the model when a policy exists")

        def policy(self, pid):
            return {"id": pid}

    c = client(planner=Ready(), trips=trips)
    body = c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).json()
    assert body["trip"]["distributed"] is True
    assert c.get(f"/api/trips/{body['trip']['id']}").json()["policy"] == {"id": "p1"}


def test_planner_error_is_reported():
    class Broken:
        enabled = True

        def assign_now(self, *a):
            return None

        def decide(self, frm, to, source, job):
            raise JobError("AI_UNAVAILABLE", "AI ใช้ไม่ได้")

        def policy(self, pid):
            return None

    c = client(planner=Broken())
    job = wait_job(c, c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).json()["jobId"])
    assert job["error"] == {"code": "AI_UNAVAILABLE", "message": "AI ใช้ไม่ได้"}


def test_body_too_large():
    r = client().post("/api/trips", content=b"x" * 20000, headers={"content-type": "application/json"})
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_rate_limit():
    c = client(city=FakeCity(), trips_per_minute=2)
    codes = [c.post("/api/trips", json={"from": SIAM, "to": VICTORY}).status_code for _ in range(3)]
    assert codes[:2] == [200, 200]
    assert codes[2] == 429


def test_no_coordinates_in_log(caplog):
    caplog.set_level(logging.DEBUG)

    class Crash:
        enabled = False

        def assign_now(self, frm, to, source):
            raise RuntimeError(f"boom {frm} {to}")

        def decide(self, *a):
            raise RuntimeError("boom")

        def policy(self, pid):
            return None

    c = client(planner=Crash())
    r = c.post("/api/trips", json={"from": SIAM, "to": VICTORY})
    assert r.status_code == 500 and r.json()["error"]["code"] == "INTERNAL"
    assert "100.534" not in r.text
    assert "100.534" not in caplog.text and "13.746" not in caplog.text


def test_ttl_bounds():
    assert ttl_for(None) == 300
    assert ttl_for(60) == 300
    assert ttl_for(1800) == 3600
    assert ttl_for(10 * 3600) == 3 * 3600


def test_trip_expires():
    now = [1000.0]
    store = TripStore(clock=lambda: now[0])
    ended = []
    store.on_end(lambda t: ended.append(t.status))
    t = store.create(source="simulated", route={"freeFlowS": 100}, distributed=False, policy_id=None,
                     reason_th="", labels=[], frm=(100.5, 13.7), to=(100.6, 13.8))
    assert "SIMULATED" in t.labels
    now[0] += 301
    assert store.get(t.id).status == "expired"
    assert ended == ["expired"]
