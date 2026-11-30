"""Incident module: build the model's `incident` object from a CCTV observation or from operator entry. Stdlib only.

From CCTV: while a queue is present the stop line discharges at its (reduced) capacity, so
  affectedCapacityFactor = mean discharge flow over queued bins / nominal capacity.
This is an estimate from camera evidence; status defaults to "suspected" (what-if) and the caller sets "confirmed".
Refuses to guess: too few queued bins, or discharge >= nominal capacity (no capacity-drop evidence), is an error.
"""
from __future__ import annotations

from ..schema import ModelError


def _need(cond, msg, path="incident"):
    if not cond:
        raise ModelError("SCENARIO_INVALID", msg, [{"code": "SCENARIO_INVALID", "path": path, "message": msg}])


def from_cctv(obs: dict, nominal_capacity_vph: float, incident_id: str, incident_type: str = "capacity_drop",
              min_queue: int = 3, min_bins: int = 3, status: str = "suspected", scenario_offset_seconds: float = 0.0) -> dict:
    _need(nominal_capacity_vph > 0, "nominal capacity must be > 0", "nominalCapacity")
    qb = [b for b in obs["bins"] if b.get("maxQueue") is not None and b["maxQueue"] >= min_queue]
    _need(len(qb) >= min_bins, f"only {len(qb)} bin(s) with queue >= {min_queue}; need >= {min_bins} (no queue evidence, or queue zone not configured)")
    discharge = sum(b["flowVph"] for b in qb) / len(qb)
    _need(discharge > 0, "zero discharge while queued: looks like a full blockage; enter the incident manually with an explicit factor")
    _need(discharge < nominal_capacity_vph, f"discharge {discharge:.0f} veh/h >= nominal {nominal_capacity_vph:.0f}: no capacity-drop evidence")
    factor = round(discharge / nominal_capacity_vph, 3)
    start = qb[0]["t0"] - obs["window"]["startSeconds"] + scenario_offset_seconds
    return {"id": incident_id, "type": incident_type, "status": status, "edgeId": obs["edgeId"],
            "startOffsetSeconds": start, "affectedCapacityFactor": factor,
            "source": {"kind": (obs.get("provenance") or {}).get("kind", "sensor_observed"), "cameraId": obs["cameraId"],
                       "note": f"factor = mean discharge {discharge:.0f} veh/h over {len(qb)} queued bins / nominal {nominal_capacity_vph:.0f} veh/h; "
                               f"detector {obs['detector']['name']} {obs['detector']['version']}; estimate, not a measurement of the cause"}}


def manual(incident_id: str, edge_id: str, factor: float, incident_type: str = "capacity_drop", status: str = "suspected",
           start_offset_seconds: float = 0.0, end_offset_seconds: float | None = None, note: str = "operator entered") -> dict:
    _need(isinstance(factor, (int, float)) and 0 < factor <= 1, "factor must be within (0, 1]", "factor")
    inc = {"id": incident_id, "type": incident_type, "status": status, "edgeId": edge_id, "startOffsetSeconds": start_offset_seconds,
           "affectedCapacityFactor": factor, "source": {"kind": "operator_entered", "note": note}}
    if end_offset_seconds is not None:
        inc["endOffsetSeconds"] = end_offset_seconds
    return inc
