"""Demand module: observed OD counts or flow rates -> demand cohorts for the model. Stdlib only.

Counts are used as given. Scaling is allowed only with an explicit factor, which is recorded in `note`.
"""
from __future__ import annotations

from ..schema import ModelError


def _window(r, path, problems):
    a, b = r.get("startSeconds"), r.get("endSeconds")
    ok = all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (a, b)) and 0 <= a < b
    if not ok:
        problems.append({"code": "SCENARIO_INVALID", "path": path, "message": "startSeconds/endSeconds: 0 <= start < end"})
    return a, b


def cohorts(rows: list[dict], profile_id: str, scale: float | None = None) -> dict:
    """rows: {fromNodeId,toNodeId,startSeconds,endSeconds} + either `vehicles` (count) or `vehiclesPerHour` (flow)."""
    problems, out = [], []
    for i, r in enumerate(rows):
        p = f"rows[{i}]"
        for k in ("fromNodeId", "toNodeId"):
            if not r.get(k):
                problems.append({"code": "SCENARIO_INVALID", "path": f"{p}.{k}", "message": "required"})
        a, b = _window(r, p, problems)
        if "vehicles" in r and "vehiclesPerHour" in r:
            problems.append({"code": "SCENARIO_INVALID", "path": p, "message": "give vehicles OR vehiclesPerHour, not both"}); continue
        if "vehicles" in r:
            n = r["vehicles"]
            if not isinstance(n, int) or isinstance(n, bool) or n <= 0:
                problems.append({"code": "SCENARIO_INVALID", "path": f"{p}.vehicles", "message": "positive integer"}); continue
        elif "vehiclesPerHour" in r:
            f = r["vehiclesPerHour"]
            if not isinstance(f, (int, float)) or isinstance(f, bool) or not f > 0:
                problems.append({"code": "SCENARIO_INVALID", "path": f"{p}.vehiclesPerHour", "message": "positive number"}); continue
            if problems:
                continue
            n = round(f * (b - a) / 3600)
            if n < 1:
                problems.append({"code": "SCENARIO_INVALID", "path": p, "message": "flow x window rounds to 0 vehicles"}); continue
        else:
            problems.append({"code": "SCENARIO_INVALID", "path": p, "message": "vehicles or vehiclesPerHour required"}); continue
        if scale is not None:
            n = max(1, round(n * scale))
        if not problems:
            out.append({"fromNodeId": r["fromNodeId"], "toNodeId": r["toNodeId"], "vehicles": n, "departureWindowSeconds": [a, b]})
    if scale is not None and not 0 < scale <= 10:
        problems.append({"code": "SCENARIO_INVALID", "path": "scale", "message": "0 < scale <= 10"})
    if not rows:
        problems.append({"code": "SCENARIO_INVALID", "path": "rows", "message": "at least one row"})
    if problems:
        raise ModelError("SCENARIO_INVALID", f"{len(problems)} problem(s) in demand rows", problems)
    d = {"profileId": profile_id, "cohorts": out}
    if scale is not None:
        d["note"] = f"counts scaled by caller-supplied factor {scale}"
    return d
