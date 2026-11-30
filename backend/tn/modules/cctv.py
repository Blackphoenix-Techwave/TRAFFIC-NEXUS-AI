"""CCTV module: OFFLINE detector output -> aggregate counts and queue estimates. Stdlib only.

Privacy by design (docs 05/11): this module never reads video, never stores frames, and rejects any input that carries
identity-like fields (plate, face, embedding, image ...). Track ids are used in memory to avoid double counting and are
NOT present in the output. Pedestrians ("person") are ignored. No live streams.

Input  detections = {"cameraId", "detector": {"name","version","threshold"},
                     "frames": [{"t": seconds, "objects": [{"track": int, "cls": str, "x": 0..1, "y": 0..1}]}]}
Config cfg        = {"cameraId", "edgeId", "countLine": [[x,y],[x,y]], "direction": "both"|"pos"|"neg",
                     "queueZone": [[x,y],...] (optional), "binSeconds": 60,
                     "stationaryDisplacement": 0.01, "stationarySeconds": 3}
`stationary*` are explicit caller choices (normalised image units), recorded in the output.
Output is camera-image evidence, not a calibrated traffic measurement: angle, light, rain and occlusion cause error.
"""
from __future__ import annotations

from collections import defaultdict

from ..schema import ModelError

VEHICLE_CLASSES = {"car", "motorcycle", "bus", "truck", "van", "pickup"}
FORBIDDEN_KEYS = {"plate", "license_plate", "licence_plate", "face", "faces", "embedding", "image", "frame_image",
                  "crop", "identity", "person_id", "ocr", "video", "thumbnail"}


def _scan(o, path, bad):
    if isinstance(o, dict):
        for k, v in o.items():
            if str(k).lower() in FORBIDDEN_KEYS:
                bad.append(f"{path}.{k}")
            _scan(v, f"{path}.{k}", bad)
    elif isinstance(o, list):
        for i, v in enumerate(o[:50]):   # keys repeat per element; the first few are enough to catch a bad schema
            _scan(v, f"{path}[{i}]", bad)


def validate_detections(d: dict) -> list[dict]:
    p = []
    bad: list[str] = []
    _scan(d, "$", bad)
    for b in bad:
        p.append({"code": "CCTV_PRIVACY", "path": b, "message": "identity-like field not accepted (privacy by design); strip it before import"})
    det = (d or {}).get("detector") or {}
    for k in ("name", "version"):
        if not det.get(k):
            p.append({"code": "DATA_PROVENANCE_REQUIRED", "path": f"detector.{k}", "message": "required (which model produced these detections)"})
    if not isinstance(det.get("threshold"), (int, float)):
        p.append({"code": "DATA_PROVENANCE_REQUIRED", "path": "detector.threshold", "message": "required"})
    if not (d or {}).get("cameraId"):
        p.append({"code": "DATA_PROVENANCE_REQUIRED", "path": "cameraId", "message": "required"})
    fr = (d or {}).get("frames")
    if not isinstance(fr, list) or not fr:
        p.append({"code": "SCENARIO_INVALID", "path": "frames", "message": "non-empty list"})
    else:
        last = -1e18
        for i, f in enumerate(fr):
            t = f.get("t") if isinstance(f, dict) else None
            if not isinstance(t, (int, float)) or t < last:
                p.append({"code": "SCENARIO_INVALID", "path": f"frames[{i}].t", "message": "numeric and non-decreasing"}); break
            last = t
    return p


def _seg_cross(a, b, c, d):
    """Does the track step a->b cross the count segment c->d? Half-open on the line so a point exactly on it is not lost.
    Returns (crossed, side) where side > 0 means the step started on the positive side of c->d."""
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    o1, o2, o3, o4 = o(a, b, c), o(a, b, d), o(c, d, a), o(c, d, b)
    crossed = (o1 >= 0) != (o2 >= 0) and (o3 >= 0) != (o4 >= 0)
    return crossed, (o3 if o3 != 0 else -o4)


def _in_poly(pt, poly):
    x, y, inside = pt[0], pt[1], False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def summarize(det: dict, cfg: dict) -> dict:
    pr = validate_detections(det)
    for k in ("cameraId", "edgeId"):
        if not cfg.get(k):
            pr.append({"code": "SCENARIO_INVALID", "path": f"cfg.{k}", "message": "required"})
    if cfg.get("cameraId") and det.get("cameraId") and cfg["cameraId"] != det["cameraId"]:
        pr.append({"code": "SCENARIO_INVALID", "path": "cfg.cameraId", "message": "does not match detections.cameraId"})
    line = cfg.get("countLine")
    if not (isinstance(line, list) and len(line) == 2):
        pr.append({"code": "SCENARIO_INVALID", "path": "cfg.countLine", "message": "[[x,y],[x,y]]"})
    if cfg.get("direction", "both") not in ("both", "pos", "neg"):
        pr.append({"code": "SCENARIO_INVALID", "path": "cfg.direction", "message": "both|pos|neg"})
    binsec = cfg.get("binSeconds", 60)
    if not isinstance(binsec, (int, float)) or binsec <= 0:
        pr.append({"code": "SCENARIO_INVALID", "path": "cfg.binSeconds", "message": "> 0"})
    zone = cfg.get("queueZone")
    if zone and (len(zone) < 3 or not all(k in cfg for k in ("stationaryDisplacement", "stationarySeconds"))):
        pr.append({"code": "SCENARIO_INVALID", "path": "cfg.queueZone", "message": ">= 3 points, and stationaryDisplacement + stationarySeconds must be set explicitly"})
    if pr:
        code = "CCTV_PRIVACY" if any(x["code"] == "CCTV_PRIVACY" for x in pr) else (
            "DATA_PROVENANCE_REQUIRED" if all(x["code"] == "DATA_PROVENANCE_REQUIRED" for x in pr) else "SCENARIO_INVALID")
        raise ModelError(code, f"{len(pr)} problem(s) in CCTV input", pr)

    frames = det["frames"]
    t0 = frames[0]["t"]
    nb = int((frames[-1]["t"] - t0) // binsec) + 1
    cross, qmax = [0] * nb, [0] * nb
    last, counted, hist = {}, set(), defaultdict(list)
    dirn = cfg.get("direction", "both")
    for f in frames:
        b = int((f["t"] - t0) // binsec)
        q = 0
        for o in f.get("objects", []):
            if o.get("cls") not in VEHICLE_CLASSES:
                continue
            tid, pt = o["track"], (o["x"], o["y"])
            if tid in last and tid not in counted:
                hit, side = _seg_cross(last[tid], pt, line[0], line[1])
                if hit and (dirn == "both" or (dirn == "pos") == (side > 0)):
                    cross[b] += 1; counted.add(tid)
            last[tid] = pt
            if zone and _in_poly(pt, zone):
                h = hist[tid]; h.append((f["t"], pt))
                while h and f["t"] - h[0][0] > cfg["stationarySeconds"]:
                    h.pop(0)
                if h and f["t"] - h[0][0] >= cfg["stationarySeconds"] * 0.9 and \
                        ((pt[0] - h[0][1][0]) ** 2 + (pt[1] - h[0][1][1]) ** 2) ** 0.5 <= cfg["stationaryDisplacement"]:
                    q += 1
            else:
                hist.pop(tid, None)
        qmax[b] = max(qmax[b], q)
    bins = [{"t0": t0 + i * binsec, "crossings": cross[i], "flowVph": round(cross[i] * 3600 / binsec, 1),
             "maxQueue": qmax[i] if zone else None} for i in range(nb)]
    return {"cameraId": cfg["cameraId"], "edgeId": cfg["edgeId"], "binSeconds": binsec,
            "window": {"startSeconds": t0, "endSeconds": frames[-1]["t"]}, "bins": bins,
            "totalCrossings": sum(cross), "detector": det["detector"],
            "settings": {k: cfg.get(k) for k in ("countLine", "direction", "queueZone", "stationaryDisplacement", "stationarySeconds")},
            "provenance": {"kind": "synthetic" if det.get("synthetic") else "sensor_observed", "cameraId": cfg["cameraId"],
                           "note": "aggregate of offline detector output" + (" (SYNTHETIC input)" if det.get("synthetic") else "")},
            "labels": (["SYNTHETIC"] if det.get("synthetic") else ["OBSERVED-DETECTOR-OUTPUT"]) + ["NOT-CALIBRATED"],
            "privacy": {"framesStored": False, "trackIdsInOutput": False, "personsCounted": False},
            "limits": ["counts depend on detector recall/precision, camera angle, light, rain and occlusion; validate against manual counts before relying on them"]}


def yolo_detections(video_path: str, camera_id: str, weights: str, version: str, threshold: float = 0.35, fps: float = 0.0, max_seconds: float | None = None) -> dict:
    """OPTIONAL adapter: run a pretrained YOLO on a LOCAL file the caller is authorised to use; keep only centroids.

    Needs `ultralytics` (not a dependency of this package) and weights with a licence the caller has checked.
    Not exercised by the test-suite (no weights in this repo). Frames are never written; person/other classes are dropped.
    """
    try:
        from ultralytics import YOLO  # type: ignore
    except ImportError as e:
        raise ModelError("SCENARIO_INVALID", "ultralytics is not installed; run any detector elsewhere and import its JSON output") from e
    if not fps > 0:
        raise ModelError("SCENARIO_INVALID", "fps of the source video must be given (> 0)")
    model = YOLO(weights)
    names = model.names
    frames = []
    for res in model.track(source=video_path, stream=True, persist=True, conf=threshold, verbose=False):
        t = len(frames) / fps
        h, w = res.orig_shape
        objs = []
        for b in (res.boxes if res.boxes is not None else []):
            if b.id is None:
                continue
            cls = names[int(b.cls)]
            if cls not in VEHICLE_CLASSES:
                continue
            x1, y1, x2, y2 = (float(v) for v in b.xyxy[0])
            objs.append({"track": int(b.id), "cls": cls, "x": (x1 + x2) / 2 / w, "y": (y1 + y2) / 2 / h})
        frames.append({"t": t, "objects": objs})
        if max_seconds and t > max_seconds:
            break
    return {"cameraId": camera_id, "detector": {"name": "ultralytics-yolo", "version": version, "threshold": threshold}, "frames": frames}
