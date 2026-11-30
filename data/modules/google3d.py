"""Google Photorealistic 3D Tiles pass-through proxy for the /photo3d page. Stdlib only. Needs the USER's own Google Maps Platform key.

Key: environment variable TN_GOOGLE_MAPS_KEY (Map Tiles API enabled, billing on), read at request time. It is never written to disk, logged,
returned to the browser or put in an error message: the browser asks this server for `/v1/3dtiles/...` and the server adds `key=` on the way out.

Rules this module is built around (Map Tiles API policies, https://developers.google.com/maps/documentation/tile/policies, read 2026-11):
  * attribution + the Google logo must be shown by whatever renders the tiles (done in web/photo3d.html, from the tiles' own copyright field);
  * no caching/extraction: nothing is stored here (Raw(no_store=True), no disk, no memory cache); the browser may only keep what Cache-Control allows;
  * do not trace or derive our own models from the tiles: /photo3d is a viewer only, the hand-built landmark layer never reads from it.
Only paths under /v1/3dtiles/ are forwarded (no open proxy). Local counters stop runaway use before Google's billing does: ROOT_CAP root-tileset
requests (the billable unit as far as we know -- check your own pricing page) and TILE_CAP other requests per UTC day, in memory, reset on restart.
"""
from __future__ import annotations

import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from ..schema import ModelError
from .osm import USER_AGENT

BASE = "https://tile.googleapis.com"
ENV = "TN_GOOGLE_MAPS_KEY"
PREFIX = "/v1/3dtiles/"
ROOT_CAP = 40
TILE_CAP = 30000
ATTRIBUTION = "ภาพ 3D © Google (Photorealistic 3D Tiles) — ดูอย่างเดียว ไม่เก็บ ไม่ใช้สร้างโมเดล"
_lock = threading.Lock()
_q = {"day": None, "root": 0, "tile": 0}


def _key() -> str:
    k = (os.environ.get(ENV) or "").strip().strip("'\"").strip()
    if not k:
        raise ModelError("NOT_CONFIGURED", f"ยังไม่ได้ตั้งค่า Google Maps API key — ใส่ {ENV}=... ในไฟล์ .env แล้วรีสตาร์ตเซิร์ฟเวอร์ (เปิดใช้ Map Tiles API และผูกการเรียกเก็บเงินก่อน)")
    return k


def _roll():
    day = time.strftime("%Y-%m-%d", time.gmtime())
    if _q["day"] != day:
        _q.update(day=day, root=0, tile=0)


def status() -> dict:
    with _lock:
        _roll()
        used = dict(_q)
    return {"configured": bool((os.environ.get(ENV) or "").strip()), "rootToday": used["root"], "tilesToday": used["tile"], "rootCap": ROOT_CAP, "tileCap": TILE_CAP,
            "attribution": ATTRIBUTION}


def _spend(root: bool):
    with _lock:
        _roll()
        kind, cap = ("root", ROOT_CAP) if root else ("tile", TILE_CAP)
        if _q[kind] >= cap:
            raise ModelError("RATE_LIMITED", f"ใช้โควตา Google 3D วันนี้ถึงเพดานที่ตั้งไว้แล้ว ({kind}: {_q[kind]}/{cap}) — รอพรุ่งนี้ (UTC) หรือรีสตาร์ตเซิร์ฟเวอร์")
        _q[kind] += 1


def forward(path: str, query: str):
    """Forward one GET to tile.googleapis.com. Returns (body bytes, content-type). Nothing is stored."""
    if not path.startswith(PREFIX) or ".." in path or "//" in path[1:]:
        raise ModelError("NOT_FOUND", "path")
    key = _key()
    _spend(root=path.rstrip("/").endswith("root.json"))
    q = [(k, v) for k, v in urllib.parse.parse_qsl(query, keep_blank_values=True) if k.lower() != "key"]      # never trust a client-supplied key
    q.append(("key", key))
    url = BASE + urllib.parse.quote(path, safe="/%:@") + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read(), r.headers.get("Content-Type", "application/octet-stream")
    except urllib.error.HTTPError as e:
        raise ModelError("UPSTREAM", f"Google ตอบ HTTP {e.code} ({'key ไม่ถูกต้องหรือยังไม่ได้เปิด Map Tiles API/การเรียกเก็บเงิน' if e.code in (400, 403) else 'ไม่พบข้อมูลบริเวณนี้' if e.code == 404 else 'ลองใหม่ภายหลัง'})")
    except Exception as e:  # network
        raise ModelError("UPSTREAM", str(e).replace(key, "***")[:200])
