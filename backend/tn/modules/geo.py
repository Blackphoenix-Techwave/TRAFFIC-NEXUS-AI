"""Geo module: place / address search (OpenStreetMap Nominatim) so a scenario can be placed anywhere, not only at the user's position.

Explicit, user-triggered only (no autocomplete): Nominatim's usage policy asks for <= 1 request/second, an identifying User-Agent
and attribution, so requests are serialised with a 1.1 s gap and results cached for an hour. The typed text IS sent to
nominatim.openstreetmap.org. Data (c) OpenStreetMap contributors, ODbL. Stdlib only.
"""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from ..schema import ModelError
from .osm import USER_AGENT

ENDPOINT = "https://nominatim.openstreetmap.org/search"
ATTRIBUTION = "© OpenStreetMap contributors (Nominatim), ODbL 1.0"
_lock = threading.Lock()
_last = [0.0]
_cache: dict = {}
CACHE_SECONDS = 3600


def parse(results: list) -> list:
    out = []
    for r in results if isinstance(results, list) else []:
        try:
            lat, lon = float(r["lat"]), float(r["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        out.append({"name": str(r.get("display_name") or r.get("name") or "")[:200], "lat": lat, "lon": lon, "type": str(r.get("type") or r.get("category") or "")})
    return out


def _fetch(q: str, limit: int, timeout: float):
    url = ENDPOINT + "?" + urllib.parse.urlencode({"q": q, "format": "jsonv2", "limit": limit, "accept-language": "th,en"})
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read(2_000_000))


def search(q: str, limit: int = 5, timeout: float = 20.0) -> dict:
    q = (q or "").strip()
    if not 3 <= len(q) <= 200:
        raise ModelError("SCENARIO_INVALID", "search text must be 3-200 characters")
    limit = max(1, min(int(limit), 8))
    key = (q.lower(), limit)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    with _lock:
        wait = 1.1 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            raw = _fetch(q, limit, timeout)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as ex:
            raise ModelError("UPSTREAM_ERROR", f"place search failed: {type(ex).__name__}")
    res = {"places": parse(raw), "attribution": ATTRIBUTION}
    _cache[key] = (time.time(), res)
    return res
