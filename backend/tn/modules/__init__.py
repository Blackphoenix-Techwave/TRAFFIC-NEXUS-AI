"""Optional input/output modules around the core model. The core (schema/sim/engine) never imports them.

maps      road data (GeoJSON) -> network, connectivity check, GeoJSON/SVG export
demand    observed counts or flows -> demand cohorts
cctv      OFFLINE detector output -> aggregate counts/queues (no frames, no identities kept)
incident  CCTV observation or operator entry -> incident object
builder   assemble + validate a scenario from the parts above
report    run result -> Markdown / self-contained HTML (Thai)
"""
