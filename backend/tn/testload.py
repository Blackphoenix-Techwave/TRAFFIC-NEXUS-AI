"""HD5: test requests labelled SIMULATED.

They go through exactly the same path as real users (corridor -> policy -> deficit round-robin -> ledger), so the
first one may trigger one AI decision and the rest reuse that policy. The model is never called per request.
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from fastapi import APIRouter, Header
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .jobs import Job, JobQueue, JobsBusy

if TYPE_CHECKING:
    from .allocator import AIPlanner

MAX_COUNT = 100


class TestloadBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    from_: tuple[float, float] = Field(alias="from")
    to: tuple[float, float]
    count: int = Field(ge=1, le=MAX_COUNT)

    @field_validator("from_", "to", mode="before")
    @classmethod
    def _check(cls, v):
        from .api import _lonlat

        return _lonlat(v)


def run(planner: "AIPlanner", frm, to, count: int, job: Job) -> dict:
    by_route: dict[str, int] = {}
    distributed = 0
    first = True
    for _ in range(count):
        trip = planner.assign_now(frm, to, "simulated") or planner.request(frm, to, "simulated", job if first else None)
        first = False
        rid = trip.route.get("id", "?")
        by_route[rid] = by_route.get(rid, 0) + 1
        distributed += trip.distributed
        job.policy_id = trip.policy_id
    job.mode = "testload"
    parts = ", ".join(f"{k} {v}" for k, v in sorted(by_route.items()))
    job.step("testload", "done", f"สร้างคำขอทดสอบ SIMULATED {count} รายการ ({parts})"
             + ("" if distributed == count else f" ไม่ได้กระจาย {count - distributed} รายการ"))
    return by_route


def router(planner: "AIPlanner", jobs: JobQueue) -> APIRouter:
    from .allocator import check_pin
    from .api import ApiError, in_area

    r = APIRouter()

    @r.post("/testload")
    def create(body: TestloadBody, x_operator_pin: str | None = Header(default=None)):
        check_pin(x_operator_pin)
        if not (in_area(body.from_) and in_area(body.to)):
            raise ApiError("OUT_OF_AREA", "ต้นทางหรือปลายทางอยู่นอกพื้นที่ให้บริการ")
        frm, to, count = body.from_, body.to, body.count
        try:
            job = jobs.submit("testload", lambda j: run(planner, frm, to, count, j))
        except JobsBusy:
            raise ApiError("RATE_LIMITED", "ระบบมีงานค้างมาก กรุณาลองใหม่")
        return {"jobId": job.id, "labels": ["SIMULATED"]}

    @r.delete("/testload")
    def clear(x_operator_pin: str | None = Header(default=None)):
        check_pin(x_operator_pin)
        return {"removed": planner.trips.remove_simulated()}

    return r
