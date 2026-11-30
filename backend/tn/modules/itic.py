"""iTIC module: live Thai traffic-incident feed (iTIC Foundation / Longdo, CC-BY 4.0). Stdlib only.

Feed: https://event.longdo.com/feed/json (open, no key, ~60 s cache). Attribution is mandatory: "iTIC Foundation / Longdo Traffic, CC-BY 4.0".
The feed also carries non-traffic items (earthquake sensor events): those are dropped. Event times are Thailand local time (UTC+7).
Fetched server-side with a 60 s cache (never per page view); if the feed is down the last good copy is returned and marked stale.
The what-if capacity factor per incident kind is a placeholder assumption, not a measurement.
"""
from __future__ import annotations

import json
import math
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from ..schema import ModelError
from .osm import USER_AGENT

FEED = "https://event.longdo.com/feed/json"
CAMERA_FEED = "https://camera.longdo.com/feed/?command=json"        # listed on https://traffic.longdo.com/feed/ ("Cameras (for web users): RSS / JSON")
CAMERA_HOST_SUFFIX = ".iticfoundation.org"                          # only streams hosted by iTIC itself are ever passed to the browser player
CAMERA_CACHE_SECONDS = 300
ATTRIBUTION = "ที่มา: iTIC Foundation / Longdo Traffic (CC-BY 4.0) — https://iticfoundation.org/"
TH = timezone(timedelta(hours=7))
CACHE_SECONDS = 60
# icon -> (label_th, emoji, what-if capacity factor)
KINDS = {"accident": ("อุบัติเหตุ", "🚗💥", 0.3), "roadclosed": ("ปิดถนน", "⛔", 0.15), "diversion": ("เบี่ยงจราจร", "↪️", 0.5), "flood": ("น้ำท่วม", "🌊", 0.3),
         "construction": ("ก่อสร้าง", "👷", 0.5), "brokendown": ("รถเสีย", "🛑", 0.5), "carbreakdown": ("รถเสีย", "🛑", 0.5), "checkpoint": ("ด่านตรวจ", "👮", 0.7), "jam": ("รถติด", "🐢", 0.6),
         "event": ("จัดงาน/กิจกรรม", "🎪", 0.7), "warning": ("ระวัง", "⚠️", 0.8), "information": ("ข่าวสารจราจร", "ℹ️", 0.9)}
DEFAULT_KIND = ("เหตุจราจรอื่น ๆ", "❗", 0.7)
EXCLUDED = {"earthquake"}
_lock = threading.Lock()
_state = {"t": 0.0, "events": None, "stale": False}


def _fetch(timeout=20):
    req = urllib.request.Request(FEED, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read(5_000_000))


def _time(s):
    try:
        return datetime.strptime(str(s).strip(), "%Y-%m-%d %H:%M:%S").replace(tzinfo=TH)
    except ValueError:
        return None


def parse(raw) -> list:
    out, seen = [], set()
    for e in raw if isinstance(raw, list) else []:
        if not isinstance(e, dict):
            continue
        icon = str(e.get("icon") or "").strip()
        if icon in EXCLUDED:
            continue
        try:
            lat, lon = float(e["latitude"]), float(e["longitude"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180) or math.isnan(lat + lon):
            continue
        st, sp = _time(e.get("start")), _time(e.get("stop"))
        key = (e.get("title"), round(lat, 5), round(lon, 5), e.get("start"))
        if st is None or sp is None or key in seen:
            continue
        seen.add(key)
        label, emoji, factor = KINDS.get(icon, DEFAULT_KIND)
        try:
            sev = int(e.get("severity")) if str(e.get("severity", "")).strip() != "" else None
        except ValueError:
            sev = None
        out.append({"id": str(e.get("eid")), "icon": icon, "kind_th": label, "emoji": emoji, "title": str(e.get("title") or "").strip()[:200],
                    "title_en": str(e.get("title_en") or "").strip()[:200], "description": " ".join(str(e.get("description") or "").split())[:600],
                    "lat": lat, "lon": lon, "severity": sev, "startsAt": st.isoformat(), "stopsAt": sp.isoformat(), "contributor": str(e.get("contributor") or "")[:60],
                    "simFactor": factor, "_start": st.timestamp(), "_stop": sp.timestamp()})
    return out


def events(bbox=None, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    if bbox is not None:
        try:
            s, w, n, e = (float(x) for x in bbox)
        except (TypeError, ValueError):
            raise ModelError("SCENARIO_INVALID", "bbox must be [south, west, north, east]")
        if n - s > 0.5 or e - w > 0.5:
            raise ModelError("SCENARIO_INVALID", "bbox too large (max 0.5 degrees per side)")
    with _lock:
        if _state["events"] is None or time.time() - _state["t"] >= CACHE_SECONDS:
            try:
                _state["events"] = parse(_fetch()); _state["t"] = time.time(); _state["stale"] = False
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as ex:
                if _state["events"] is None:
                    raise ModelError("UPSTREAM_ERROR", f"iTIC feed unavailable: {type(ex).__name__}")
                _state["stale"] = True; _state["t"] = time.time() - CACHE_SECONDS + 15      # retry in 15 s
        evs, stale = list(_state["events"]), _state["stale"]
    act = [{k: v for k, v in x.items() if not k.startswith("_")} for x in evs
           if x["_start"] <= now + 300 and x["_stop"] >= now and (bbox is None or (s <= x["lat"] <= n and w <= x["lon"] <= e))]
    return {"events": act[:500], "stale": stale, "attribution": ATTRIBUTION, "license": "CC-BY 4.0", "fetchedAt": _state["t"]}


def snapshot() -> tuple:
    """(parsed events incl. private _start/_stop, stale, fetchedAt) from the same 60 s cache as events(): used by iticlog to watch the feed over time."""
    events(None)
    with _lock:
        return list(_state["events"] or []), _state["stale"], _state["t"]


# ---------------- CCTV cameras (iTIC): metadata + HLS stream addresses; the browser plays the stream itself ----------------
_cam = {"t": 0.0, "cams": None, "stale": False}


def _fetch_cameras(timeout=20):
    req = urllib.request.Request(CAMERA_FEED, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read(5_000_000))


def _itic_host(url) -> bool:
    import urllib.parse
    try:
        u = urllib.parse.urlparse(str(url))
    except ValueError:
        return False
    return u.scheme == "https" and bool(u.hostname) and u.hostname.endswith(CAMERA_HOST_SUFFIX)


def _hls_ok(url) -> bool:
    import urllib.parse
    try:
        u = urllib.parse.urlparse(str(url))
    except ValueError:
        return False
    return u.scheme == "https" and bool(u.hostname) and u.hostname.endswith(CAMERA_HOST_SUFFIX) and u.path.endswith(".m3u8")


def parse_cameras(raw) -> list:
    """Feed rows -> cameras. `live` = has a playable HLS address on an iTIC host and is not the 'temporarily suspended' placeholder. Nothing is invented."""
    import re
    out, seen = [], set()
    for r in raw if isinstance(raw, list) else []:
        if not isinstance(r, dict):
            continue
        try:
            lat, lon = float(r["latitude"]), float(r["longitude"])
        except (KeyError, TypeError, ValueError):
            continue
        cid = str(r.get("camid") or "").strip()
        if not cid or cid in seen or not (-90 <= lat <= 90 and -180 <= lon <= 180) or math.isnan(lat + lon):
            continue
        seen.add(cid)
        title = " ".join(str(r.get("title") or "").split())[:200]
        m = re.match(r"^\((.*?)\)\s*(.*)$", title)
        province, name = (m.group(1), m.group(2)) if m else ("ไม่ระบุ", title)
        hls = str(r.get("hls_url") or "").strip()
        suspended = (not hls) or bool(re.search(r"tempsus\.m3u8", hls, re.I))
        out.append({"id": cid, "name": name or title, "province": province[:60], "lat": lat, "lon": lon, "org": str(r.get("organization") or "")[:60],
                    "hls": hls if (not suspended and _hls_ok(hls)) else None, "suspended": suspended,
                    "live": (not suspended) and _hls_ok(hls)})
    return out


def cameras(bbox=None) -> dict:
    with _lock:
        if _cam["cams"] is None or time.time() - _cam["t"] >= CAMERA_CACHE_SECONDS:
            try:
                _cam["cams"] = parse_cameras(_fetch_cameras()); _cam["t"] = time.time(); _cam["stale"] = False
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as ex:
                if _cam["cams"] is None:
                    raise ModelError("UPSTREAM_ERROR", f"iTIC camera feed unavailable: {type(ex).__name__}")
                _cam["stale"] = True; _cam["t"] = time.time() - CAMERA_CACHE_SECONDS + 15
        cams, stale = list(_cam["cams"]), _cam["stale"]
    if bbox is not None:
        try:
            s, w, n, e = (float(x) for x in bbox)
        except (TypeError, ValueError):
            raise ModelError("SCENARIO_INVALID", "bbox must be [south, west, north, east]")
        cams = [c for c in cams if s <= c["lat"] <= n and w <= c["lon"] <= e]
    return {"cameras": cams, "total": len(cams), "live": sum(1 for c in cams if c["live"]), "suspended": sum(1 for c in cams if c["suspended"]), "stale": stale,
            "attribution": "กล้อง: iTIC Foundation / Longdo Traffic · แสดงเพื่อดูภาพสดเท่านั้น (ไม่บันทึก ไม่ประมวลผลภาพ) — ยังไม่ได้ยืนยันเงื่อนไขการใช้ภาพกล้องกับ iTIC",
            "fetchedAt": _cam["t"]}


# ---------------- camera health: is the stream really LIVE? (measured from the server's own file timestamps, not guessed) ----------------
# Finding (2026-11-10): several Chachoengsao cameras serve a playlist whose sequence number keeps counting but whose segment files were last written 2+ days
# earlier -> a replayed loop, not live video. "Playlist moves" (the demo's test) is therefore NOT enough. Last-Modified of the newest segment vs the server's
# own Date header is: Bangkok cameras showed 0-2 s, the loop cameras 189 000-211 000 s. (Overlay clocks are unreliable too: one live Bangkok camera prints 2022.)
HEALTH_TTL = 90
LIVE_MAX_AGE_S, DELAYED_MAX_AGE_S = 45, 300
_health = {"map": {}}


def _http(url: str, method: str = "GET", timeout: float = 7.0, limit: int = 200_000):
    """-> (status, {lower-case header: value}, body bytes). Never raises on HTTP errors; returns (None, {}, b"") when unreachable."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, (r.read(limit) if method == "GET" else b"")
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, b""
    except (urllib.error.URLError, TimeoutError, OSError):
        return None, {}, b""


def _epoch(v):
    import email.utils
    try:
        return email.utils.parsedate_to_datetime(v).timestamp() if v else None
    except (TypeError, ValueError):
        return None


def classify_age(age_s) -> str:
    if age_s is None:
        return "unverified"
    if age_s < -30:
        return "unverified"                                   # server clock oddity: refuse to call it live
    if age_s <= LIVE_MAX_AGE_S:
        return "live"
    return "delayed" if age_s <= DELAYED_MAX_AGE_S else "old"


def probe_camera(c: dict, fetch=_http, now: float | None = None) -> dict:
    """One camera: playlist -> newest segment -> age of that file by the server's own clock."""
    import urllib.parse
    url = c.get("hls")
    if not url or not _hls_ok(url):
        return {"state": "down", "reason": "ไม่มีที่อยู่สตรีมที่ใช้ได้"}
    st, hd, body = fetch(url, "GET")
    if st != 200 or not body.lstrip().startswith(b"#EXTM3U"):
        return {"state": "down", "reason": f"เพลย์ลิสต์ไม่ตอบ (HTTP {st})" if st else "เซิร์ฟเวอร์กล้องไม่ตอบ"}
    lines = [l.strip() for l in body.decode("utf8", "replace").splitlines()]
    segs = [l for l in lines if l and not l.startswith("#")]
    if not segs:
        return {"state": "down", "reason": "เพลย์ลิสต์ว่าง"}
    seg_url = urllib.parse.urljoin(url, segs[-1])
    if not _itic_host(seg_url):
        return {"state": "unverified", "reason": "ชิ้นวิดีโออยู่นอกเซิร์ฟเวอร์ iTIC จึงไม่ตรวจ"}
    st2, hd2, _ = fetch(seg_url, "HEAD")
    if st2 in (405, 501):
        st2, hd2, _ = fetch(seg_url, "GET")
    if st2 != 200:
        return {"state": "down", "reason": f"ชิ้นวิดีโอล่าสุดเปิดไม่ได้ (HTTP {st2})" if st2 else "ชิ้นวิดีโอล่าสุดไม่ตอบ"}
    lm = _epoch(hd2.get("last-modified")); ref = _epoch(hd2.get("date")) or _epoch(hd.get("date")) or (now if now is not None else time.time())
    if lm is None:
        return {"state": "unverified", "reason": "เซิร์ฟเวอร์ไม่ระบุเวลาแก้ไขไฟล์ ตรวจความสดไม่ได้"}
    age = round(ref - lm)
    state = classify_age(age)
    reason = {"live": f"ไฟล์ล่าสุดเขียนเมื่อ {max(age, 0)} วินาทีที่แล้ว", "delayed": f"ภาพหน่วง: ไฟล์ล่าสุดเก่า {age} วินาที",
              "old": f"ไม่ใช่ภาพสด: ไฟล์ล่าสุดถูกเขียนเมื่อ {_human_age(age)} (น่าจะเป็นคลิปเก่าที่เล่นวน)", "unverified": "เวลาจากเซิร์ฟเวอร์ผิดปกติ ตรวจไม่ได้"}[state]
    return {"state": state, "ageS": age, "reason": reason}


def _human_age(s: float) -> str:
    return f"{round(s / 86400, 1)} วัน" if s >= 86400 else f"{round(s / 3600, 1)} ชั่วโมง" if s >= 3600 else f"{round(s / 60)} นาที"


def camera_health(ids=None, force: bool = False, fetch=_http) -> dict:
    """Health of the cameras that have a stream (all of them, or just `ids`). Per-camera results are cached HEALTH_TTL seconds: iTIC's servers are slow and
    shared, so a page view must never fan out into dozens of requests. Returns only the requested cameras."""
    from concurrent.futures import ThreadPoolExecutor
    cams = [c for c in cameras()["cameras"] if c["live"]]
    if ids is not None:
        if not isinstance(ids, list) or len(ids) > 200:
            raise ModelError("SCENARIO_INVALID", "ids must be a list of at most 200 camera ids")
        want = {str(i) for i in ids}
        cams = [c for c in cams if c["id"] in want]
    now = time.time()
    with _lock:
        cached = {c["id"]: _health["map"][c["id"]] for c in cams if c["id"] in _health["map"] and now - _health["map"][c["id"]]["checkedAt"] < HEALTH_TTL}
    todo = [c for c in cams if force or c["id"] not in cached]
    if todo:
        with ThreadPoolExecutor(max_workers=8) as ex:
            res = list(ex.map(lambda c: probe_camera(c, fetch), todo))
        with _lock:
            for c, r in zip(todo, res):
                _health["map"][c["id"]] = dict(r, checkedAt=time.time())
    with _lock:
        out = {c["id"]: _health["map"][c["id"]] for c in cams}
    counts = {}
    for r in out.values():
        counts[r["state"]] = counts.get(r["state"], 0) + 1
    return {"health": out, "counts": counts, "probed": len(todo), "cached": len(todo) == 0, "ttlS": HEALTH_TTL}
