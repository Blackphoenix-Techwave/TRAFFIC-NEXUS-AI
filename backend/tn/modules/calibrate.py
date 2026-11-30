"""Calibrate module: learn how far our ETA is from what actually happened, from the ledger only. Stdlib only.

Model (deliberately simple and honest): ratio = actual / predicted. Per (day type x hour band) bucket take the median log-ratio, shrunk toward the global
median with K pseudo-trips so a bucket with 2 trips cannot swing the answer; the interval comes from the empirical residual quantiles (p10..p90), widened
while data is scarce. Nothing is applied until MIN_TOTAL trips exist (`applied: false`), and the prior is neutral (ratio 1.0): we do NOT seed it with the
Google/TomTom comparison numbers (their terms forbid using their output this way). `evaluate()` is leave-one-out, so the reported error is out-of-sample.
"""
from __future__ import annotations

import math

MIN_TOTAL = 8
K_SHRINK = 4.0
SCARCE_N = 30
BANDS = (("night", 0, 5), ("am_peak", 6, 9), ("midday", 10, 15), ("pm_peak", 16, 19), ("evening", 20, 23))


def band(hour: int) -> str:
    for name, lo, hi in BANDS:
        if lo <= hour <= hi:
            return name
    return "midday"


def _q(xs, p):
    xs = sorted(xs)
    if not xs:
        return 0.0
    k = (len(xs) - 1) * p
    lo, hi = int(math.floor(k)), int(math.ceil(k))
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def _lr(r):
    return math.log(r["actualS"] / r["predictedS"])


K_PRIOR = 6.0     # pseudo-trips of belief in the hour-of-day prior (hourprior.py) for records that start in the Bangkok metro box


def _metro(r) -> bool:
    c = r.get("cell")
    try:
        la, lo = (float(x) for x in str(c).split(","))
    except (TypeError, ValueError):
        return False
    from . import hourprior
    return hourprior.in_metro(la, lo)


def fit(records: list) -> dict:
    from . import hourprior
    rows = [r for r in records if r.get("predictedS") and r.get("actualS")]
    lrs = [_lr(r) for r in rows]
    g = _q(lrs, 0.5) if lrs else 0.0
    buckets, priors = {}, {}
    for r, x in zip(rows, lrs):
        k = (r["dayType"], band(r["hour"]))
        buckets.setdefault(k, []).append(x)
        priors.setdefault(k, []).append(math.log(hourprior.multiplier(r["hour"], r["dayType"])) if _metro(r) else 0.0)
    centers = {}
    for k, v in buckets.items():
        pb = sum(priors[k]) / len(priors[k])
        anchor = g if pb == 0.0 else (len(rows) * g + K_PRIOR * pb) / (len(rows) + K_PRIOR)      # no metro trips -> the old neutral behaviour
        centers[k] = (len(v) * _q(v, 0.5) + K_SHRINK * anchor) / (len(v) + K_SHRINK)
    resid = [x - centers[(r["dayType"], band(r["hour"]))] for r, x in zip(rows, lrs)]
    return {"n": len(rows), "global": g, "centers": centers, "priors": {k: sum(v) / len(v) for k, v in priors.items()}, "counts": {k: len(v) for k, v in buckets.items()}, "q10": _q(resid, 0.10) if resid else 0.0,
            "q90": _q(resid, 0.90) if resid else 0.0}


def predict(model: dict, hour: int, day_type: str, base_s: float) -> dict:
    """base_s = our uncorrected ETA in seconds. -> corrected median and interval, or applied=False with the reason."""
    n = model["n"]
    if n < MIN_TOTAL:
        return {"applied": False, "n": n, "need": MIN_TOTAL, "reason": f"ยังไม่มีเที่ยวจริงพอ (มี {n} ต้องการอย่างน้อย {MIN_TOTAL})"}
    key = (day_type, band(hour))
    c = model["centers"].get(key, model["global"])
    nb = model["counts"].get(key, 0)
    widen = 1.5 if n < SCARCE_N else 1.0
    lo, hi = c + model["q10"] * widen, c + model["q90"] * widen
    return {"applied": True, "n": n, "bucket": f"{day_type}/{key[1]}", "bucketN": nb, "multiplier": round(math.exp(c), 3), "medianS": round(base_s * math.exp(c)),
            "lowS": round(base_s * math.exp(min(lo, c))), "highS": round(base_s * math.exp(max(hi, c))),
            "note": f"ปรับด้วยตัวคูณ {math.exp(c):.2f} จาก {nb} เที่ยวในช่วง{key[1]} ({n} เที่ยวทั้งหมด)" + (" · ข้อมูลยังน้อย ช่วงจึงกว้างขึ้น" if widen > 1 else "")}


def evaluate(records: list) -> dict:
    """Leave-one-out: error of the raw ETA vs the calibrated ETA on trips the model never saw."""
    rows = [r for r in records if r.get("predictedS") and r.get("actualS")]
    if len(rows) < MIN_TOTAL + 1:
        return {"n": len(rows), "ready": False, "reason": f"ต้องมีอย่างน้อย {MIN_TOTAL + 1} เที่ยวจึงวัดผลนอกตัวอย่างได้ (มี {len(rows)})"}
    raw, cal, inside, bias = [], [], 0, []
    for i, r in enumerate(rows):
        m = fit(rows[:i] + rows[i + 1:])
        p = predict(m, r["hour"], r["dayType"], r["predictedS"])
        if not p["applied"]:
            continue
        raw.append(abs(r["predictedS"] - r["actualS"]) / r["actualS"])
        cal.append(abs(p["medianS"] - r["actualS"]) / r["actualS"])
        inside += p["lowS"] <= r["actualS"] <= p["highS"]
        bias.append(r["actualS"] / r["predictedS"])
    if not raw:
        return {"n": len(rows), "ready": False, "reason": "ข้อมูลไม่พอ"}
    return {"n": len(rows), "ready": True, "evaluated": len(raw), "rawMapePct": round(100 * sum(raw) / len(raw), 1), "calibratedMapePct": round(100 * sum(cal) / len(cal), 1),
            "intervalCoveragePct": round(100 * inside / len(raw), 1), "medianActualOverPredicted": round(_q(bias, 0.5), 3),
            "note": "ผลนอกตัวอย่าง (leave-one-out) · MAPE = ความคลาดเคลื่อนเฉลี่ยเป็น % ของเวลาจริง · ช่วงที่ตั้งไว้ครอบคลุมเวลาจริงกี่ % (เป้า ~80%)"}


_cache = {"sig": None, "model": None}


def current_model() -> dict:
    from . import ledger
    rows = ledger.load()
    sig = (len(rows), rows[-1]["ts"] if rows else 0, rows[-1]["actualS"] if rows else 0)
    if _cache["sig"] != sig:
        _cache.update(sig=sig, model=fit(rows))
    return _cache["model"]


def annotate(routes: list, hour: int, day_type: str) -> None:
    """Add `calibrated` to each route (display only; the ranking is not changed because the correction is the same bucket multiplier for every candidate)."""
    m = current_model()
    for r in routes:
        base = r.get("durationWithIncidentS", r.get("durationS"))
        if base:
            r["calibrated"] = predict(m, hour, day_type, base)
    from . import hourprior
    hourprior.annotate(routes, hour, day_type)


def current_model_summary() -> dict:
    m = current_model()
    return {"n": m["n"], "applied": m["n"] >= MIN_TOTAL, "need": MIN_TOTAL, "multipliers": {f"{k[0]}/{k[1]}": {"n": m["counts"][k], "x": round(math.exp(v), 3)} for k, v in m["centers"].items()},
            "globalMultiplier": round(math.exp(m["global"]), 3), "bands": _bands(m)}


def _bands(m: dict) -> list:
    """Per day type x band: our assumption (hour prior), the user's own learned multiplier (if any trips), and how many trips back it."""
    from . import hourprior
    out = []
    for d in ("working", "holiday"):
        for name, lo, hi in BANDS:
            k = (d, name)
            out.append({"dayType": d, "band": name, "hours": f"{lo:02d}-{hi:02d}", "priorX": round(math.exp(hourprior.band_log_multiplier(name, d)), 2),
                        "learnedX": round(math.exp(m["centers"][k]), 2) if k in m["centers"] else None, "n": m["counts"].get(k, 0)})
    return out
