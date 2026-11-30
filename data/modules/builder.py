"""Builder module: assemble parts into one validated scenario. Raises ModelError listing every problem."""
from __future__ import annotations

from ..schema import SCHEMA_VERSION, require_valid


def build_scenario(scenario_id: str, network: dict, demand: dict, incident: dict, experiment: dict,
                   signals: dict | None = None, label: str | None = None, result_type: str | None = None) -> dict:
    """`result_type` defaults to "synthetic" if any part is declared synthetic, else "simulated" (input is real-derived)."""
    if result_type is None:
        result_type = "synthetic" if (incident.get("source") or {}).get("kind") == "synthetic" or network.get("coordinateSystem") == "local-grid" else "simulated"
    s = {"schemaVersion": SCHEMA_VERSION, "id": scenario_id, "resultType": result_type, "network": network,
         "incident": incident, "demand": demand, "experiment": experiment}
    if label:
        s["label"] = label
    if signals:
        s["signals"] = signals
    require_valid(s)
    return s
