"""Weather module: forecast weather along a driving route (Open-Meteo, free, no key; data CC-BY 4.0, non-commercial use).

For a route we sample points every ~10-50 km, fetch the hourly forecast for them in ONE request, pick the hour in which the
vehicle is expected to be there (departure + proportional travel time) and turn it into a slow-down percentage.

HONEST LIMITS: the sampled coordinates are sent to api.open-meteo.com. The slow-down percentages in SLOWDOWN are ASSUMPTIONS
(rule-of-thumb magnitudes, not calibrated against Thai traffic data) -- they are listed in the response so they can be challenged.
Forecasts are model output, not observations. Stdlib only.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request

from ..schema import ModelError
from .osm import USER_AGENT

ENDPOINT = "https://api.open-meteo.com/v1/forecast"
ATTRIBUTION = "Weather: Open-Meteo.com (CC-BY 4.0)"
CACHE_SECONDS = 900
MAX_SAMPLES = 12
_cache: dict = {}

# WMO weather code -> (label_th, emoji, assumed fractional speed loss)
CODES = {45: ("หมอก", "🌫️", 0.10), 48: ("หมอกจัด", "🌫️", 0.15),
         51: ("ฝนละออง", "🌦️", 0.03), 53: ("ฝนละออง", "🌦️", 0.03), 55: ("ฝนละอองหนา", "🌦️", 0.05),
         56: ("ฝนละอองเยือกแข็ง", "🌧️", 0.10), 57: ("ฝนละอองเยือกแข็ง", "🌧️", 0.10),
         61: ("ฝนเล็กน้อย", "🌦️", 0.05), 63: ("ฝนปานกลาง", "🌧️", 0.10), 65: ("ฝนหนัก", "🌧️", 0.20),
         80: ("ฝนซู่เล็กน้อย", "🌦️", 0.05), 81: ("ฝนซู่ปานกลาง", "🌧️", 0.10), 82: ("ฝนซู่หนักมาก", "⛈️", 0.20),
         95: ("พายุฝนฟ้าคะนอง", "⛈️", 0.20), 96: ("พายุฝนฟ้าคะนองลูกเห็บ", "⛈️", 0.25), 99: ("พายุฝนฟ้าคะนองลูกเห็บ", "⛈️", 0.25)}
SLOWDOWN = {"codes": {k: v[2] for k, v in CODES.items()}, "visibility<1000m": 0.15, "visibility<500m": 0.20,
            "precip>=2.5mm/h": 0.10, "precip>=7.6mm/h": 0.20, "gust>=60km/h": "+0.05", "gust>=80km/h": "+0.10"}


def sample_points(path: list, total_m: float) -> list:
    """Evenly spaced points along a route path ([lon, lat, cumDistM, cumTimeS]); includes start and end."""
    n = max(2, min(MAX_SAMPLES, int(total_m // 40_000) + 2))
    out, j = [], 0
    for i in range(n):
        target = total_m * i / (n - 1)
        while j < len(path) - 1 and path[j][2] < target:
            j += 1
        p = path[j]
        out.append({"lon": p[0], "lat": p[1], "atM": round(p[2]), "tS": p[3]})
    return out


def assess(code, precip, vis, gust):
    """-> (label_th, emoji, slowdown fraction). Unknown/clear -> 0."""
    label, emoji, loss = "แจ่มใส/มีเมฆ", "☀️", 0.0
    if code in CODES:
        label, emoji, loss = CODES[code]
    if isinstance(precip, (int, float)):
        if precip >= 7.6 and loss < 0.20:
            label, emoji, loss = "ฝนหนัก", "🌧️", 0.20
        elif precip >= 2.5 and loss < 0.10:
            label, emoji, loss = "ฝนปานกลาง", "🌧️", 0.10
    if isinstance(vis, (int, float)):
        if vis < 500 and loss < 0.20:
            label, emoji, loss = "ทัศนวิสัยต่ำมาก", "🌫️", 0.20
        elif vis < 1000 and loss < 0.15:
            label, emoji, loss = "ทัศนวิสัยต่ำ", "🌫️", 0.15
    if isinstance(gust, (int, float)) and gust >= 60:
        loss += 0.10 if gust >= 80 else 0.05
        label += f" · ลมกระโชก {int(gust)} กม./ชม."
    return label, emoji, round(loss, 3)


def _fetch(points: list, timeout: float):
    q = urllib.parse.urlencode({"latitude": ",".join(f"{p[0]:.3f}" for p in points), "longitude": ",".join(f"{p[1]:.3f}" for p in points),
                                "hourly": "precipitation,weather_code,visibility,wind_gusts_10m", "forecast_days": 3, "timezone": "UTC", "timeformat": "unixtime"})
    req = urllib.request.Request(f"{ENDPOINT}?{q}", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            d = json.loads(r.read(20_000_000))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        raise ModelError("UPSTREAM_ERROR", f"ดึงพยากรณ์อากาศ (Open-Meteo) ไม่ได้: {type(e).__name__}")
    return d if isinstance(d, list) else [d]


def forecast(points: list, timeout: float = 20) -> list:
    """points: [(lat, lon)] -> list of hourly dicts {time:[...], precipitation:[...], ...}; cached 15 min per rounded point."""
    now, out, need = time.time(), {}, []
    for p in points:
        k = (round(p[0], 1), round(p[1], 1))
        hit = _cache.get(k)
        if hit and now - hit[0] < CACHE_SECONDS:
            out[k] = hit[1]
        elif k not in need:
            need.append(k)
    if need:
        for k, d in zip(need, _fetch(need, timeout)):
            h = d.get("hourly") if isinstance(d, dict) else None
            if not h or "time" not in h:
                raise ModelError("UPSTREAM_ERROR", "Open-Meteo ตอบข้อมูลไม่ครบ")
            _cache[k] = (now, h); out[k] = h
    return [out[(round(p[0], 1), round(p[1], 1))] for p in points]


def along(routes: list, depart_ts: float | None = None) -> dict:
    """For each route: samples with the forecast hour at expected arrival. Returns {"routes":[[sample,...],...]} (index = route index)."""
    depart_ts = time.time() if depart_ts is None else depart_ts
    per = [sample_points(r["path"], r["lengthM"]) for r in routes]
    flat = [(s["lat"], s["lon"]) for ss in per for s in ss]
    fc = forecast(flat)
    res, i = [], 0
    for ss in per:
        rows = []
        for s in ss:
            h = fc[i]; i += 1
            t = depart_ts + s["tS"]
            k = min(range(len(h["time"])), key=lambda x: abs(h["time"][x] - t))
            if abs(h["time"][k] - t) > 3 * 3600:                       # beyond the forecast horizon: say nothing rather than guess
                rows.append(dict(s, known=False)); continue
            g = lambda n: (h.get(n) or [None] * len(h["time"]))[k]
            label, emoji, loss = assess(g("weather_code"), g("precipitation"), g("visibility"), g("wind_gusts_10m"))
            rows.append(dict(s, known=True, label_th=label, emoji=emoji, loss=loss, precipMm=g("precipitation"), visibilityM=g("visibility"),
                             gustKmh=g("wind_gusts_10m"), etaTs=t))
        res.append(rows)
    return {"routes": res}


def now(lat, lon) -> dict:
    """Current conditions at one point (the forecast hour closest to now), for the live-city view. Open-Meteo, cached like everything here."""
    if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ModelError("SCENARIO_INVALID", "lat/lon required")
    h = forecast([(float(lat), float(lon))])[0]
    t = time.time()
    k = min(range(len(h["time"])), key=lambda i: abs(h["time"][i] - t))
    if abs(h["time"][k] - t) > 2 * 3600:
        raise ModelError("UPSTREAM_ERROR", "Open-Meteo ไม่มีข้อมูลช่วงเวลานี้")
    g = lambda n: (h.get(n) or [None] * len(h["time"]))[k]
    label, emoji, loss = assess(g("weather_code"), g("precipitation"), g("visibility"), g("wind_gusts_10m"))
    hit = _cache.get((round(float(lat), 1), round(float(lon), 1)))
    return {"label_th": label, "emoji": emoji, "slowdownPct": round(loss * 100), "precipMm": g("precipitation"), "visibilityM": g("visibility"), "gustKmh": g("wind_gusts_10m"),
            "forecastHourTs": h["time"][k], "fetchedAt": hit[0] if hit else t, "attribution": "Weather: Open-Meteo.com (CC-BY 4.0)"}
