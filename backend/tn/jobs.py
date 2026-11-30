"""Long-running work (AI decisions, refresh, test load) tracked by job id.

Job shape follows docs/contract/API.md:
    {status, kind, trace, mode, tripId, policyId, error?}
"""
from __future__ import annotations

import logging
import secrets
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

log = logging.getLogger("tn.jobs")

STATUSES = ("queued", "running", "done", "failed")


class JobsBusy(Exception):
    """Too many jobs waiting; the caller should retry later."""


class JobError(Exception):
    """A job failed with a code the web can show (message is Thai)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Job:
    def __init__(self, kind: str):
        self.id = secrets.token_urlsafe(16)
        self.kind = kind
        self.status = "queued"
        self.trace: list[dict] = []
        self.mode: str | None = None
        self.trip_id: str | None = None
        self.policy_id: str | None = None
        self.error: dict | None = None
        self.created = time.monotonic()
        self.finished: float | None = None
        self._lock = threading.Lock()

    def step(self, step: str, status: str = "running", note: str | None = None) -> None:
        """Record a trace step. Calling again with the same step updates it."""
        with self._lock:
            at = round(time.monotonic() - self.created, 2)
            for item in self.trace:
                if item["step"] == step:
                    item.update(status=status, atS=at)
                    if note is not None:
                        item["noteTh"] = note
                    return
            item = {"step": step, "status": status, "atS": at}
            if note is not None:
                item["noteTh"] = note
            self.trace.append(item)

    def to_dict(self) -> dict:
        with self._lock:
            out: dict[str, Any] = {
                "id": self.id,
                "status": self.status,
                "kind": self.kind,
                "trace": [dict(t) for t in self.trace],
                "mode": self.mode,
                "tripId": self.trip_id,
                "policyId": self.policy_id,
            }
            if self.error:
                out["error"] = dict(self.error)
            return out


class JobQueue:
    """Thread pool with a cap on waiting jobs and expiry of finished ones."""

    def __init__(self, workers: int = 4, max_pending: int = 64, ttl_s: float = 600.0, timeout_s: float = 120.0):
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="tn-job")
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self.max_pending = max_pending
        self.ttl_s = ttl_s
        self.timeout_s = timeout_s

    def submit(self, kind: str, fn: Callable[[Job], None]) -> Job:
        """Run fn(job) in the background. fn sets job.trip_id / policy_id / mode."""
        self._purge()
        with self._lock:
            pending = sum(1 for j in self._jobs.values() if j.status in ("queued", "running"))
            if pending >= self.max_pending:
                raise JobsBusy()
            job = Job(kind)
            self._jobs[job.id] = job
        self._pool.submit(self._run, job, fn)
        return job

    def get(self, job_id: str) -> Job | None:
        self._purge()
        with self._lock:
            return self._jobs.get(job_id)

    def _run(self, job: Job, fn: Callable[[Job], None]) -> None:
        job.status = "running"
        try:
            fn(job)
            if time.monotonic() - job.created > self.timeout_s:
                raise JobError("TIMEOUT", "งานใช้เวลานานเกินกำหนด")
            job.status = "done"
        except JobError as e:
            job.error = {"code": e.code, "message": e.message}
            job.status = "failed"
        except Exception:  # never leak internals (may contain coordinates) to the client or log
            log.error("job %s (%s) failed", job.id[:6], job.kind)
            job.error = {"code": "INTERNAL", "message": "เกิดข้อผิดพลาดภายในระบบ"}
            job.status = "failed"
        finally:
            job.finished = time.monotonic()

    def _purge(self) -> None:
        now = time.monotonic()
        with self._lock:
            for jid in [j.id for j in self._jobs.values() if j.finished and now - j.finished > self.ttl_s]:
                del self._jobs[jid]

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)
