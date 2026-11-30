"""Vision module: YOLOX (ONNX) vehicle detection + light tracking on a LOCAL video file or stream, feeding the cctv module.

Runtime: onnxruntime + numpy (no ultralytics/torch/opencv) and ffmpeg for decoding. Model: YOLOX (Apache-2.0), COCO-80 classes, ONNX
export with raw (undecoded) head outputs, 416x416 input, BGR 0..255, letterbox pad 114. Only car/motorcycle/bus/truck are kept; people and
all other classes are dropped at once. Frames live in memory only: nothing is written to disk (except the optional debug preview).

Tiling: small objects (aerial / far-field cameras) vanish at 416 px, so a region of interest is cropped by ffmpeg, scaled up, and cut into
overlapping 416 px tiles; detections are merged with NMS. Output tracks are in-memory ids used for counting and are NOT kept in results.

Honest limits: a detector + a greedy tracker is not a calibrated traffic sensor. Counts depend on camera angle, resolution, light and
occlusion and must be checked against manual counts; a MOVING camera (drone) makes line counts / queues meaningless.
"""
from __future__ import annotations

import os
import subprocess
import time

import numpy as np

from ..schema import ModelError
from . import cctv

COCO_VEHICLES = {2: "car", 3: "motorcycle", 5: "bus", 7: "truck"}
MODEL_NAME, MODEL_VERSION = "YOLOX-tiny", "0.1.1rc0 (COCO-80, ONNX)"
INPUT = 416


def _grids(size=INPUT, strides=(8, 16, 32)):
    gs, ss = [], []
    for s in strides:
        n = size // s
        xv, yv = np.meshgrid(np.arange(n), np.arange(n))
        g = np.stack((xv, yv), 2).reshape(1, -1, 2)
        gs.append(g); ss.append(np.full((1, g.shape[1], 1), s))
    return np.concatenate(gs, 1).astype(np.float32), np.concatenate(ss, 1).astype(np.float32)


_G, _S = _grids()


def decode(raw: np.ndarray, conf: float = 0.3, nms_iou: float = 0.45):
    """Raw YOLOX head output (1, 3549, 85) -> list of (x1, y1, x2, y2, score, class_name) in 416x416 input pixels."""
    o = raw.copy()
    o[..., :2] = (o[..., :2] + _G) * _S
    o[..., 2:4] = np.exp(o[..., 2:4]) * _S
    o = o[0]
    cls_ids = np.array(sorted(COCO_VEHICLES))
    scores = o[:, 4:5] * o[:, 5:][:, cls_ids]                      # objectness x class probability, vehicle classes only
    best = scores.argmax(1); sc = scores[np.arange(len(o)), best]
    keep = sc >= conf
    if not keep.any():
        return []
    b, sc, best = o[keep, :4], sc[keep], best[keep]
    boxes = np.stack([b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2, b[:, 0] + b[:, 2] / 2, b[:, 1] + b[:, 3] / 2], 1)
    return [(*boxes[i].tolist(), float(sc[i]), COCO_VEHICLES[int(cls_ids[best[i]])]) for i in nms(boxes, sc, nms_iou)]


def iou(a, b):
    ix1, iy1, ix2, iy2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / u if u > 0 else 0.0


def nms(boxes, scores, thr):
    order, keep = list(np.argsort(-scores)), []
    while order:
        i = order.pop(0); keep.append(i)
        order = [j for j in order if iou(boxes[i], boxes[j]) < thr]
    return keep


def enhance(img: np.ndarray, min_std: float = 40.0):
    """Contrast recovery for hazy / washed-out frames (dirty lens, fog, glare). numpy only. Per-channel 1-99 percentile stretch, applied ONLY when the frame's
    luminance spread is below `min_std` (a normal-contrast frame is returned untouched). -> (image, applied). Pixels are not invented: it is a monotone stretch."""
    g = img.astype(np.float32)
    if float(g.mean(axis=2).std()) >= min_std:
        return img, False
    out = np.empty_like(g)
    for ch in range(3):
        lo, hi = np.percentile(g[..., ch], (1, 99))
        if hi - lo < 8:                                    # nearly flat (black/blank frame): stretching would only amplify noise
            return img, False
        out[..., ch] = (g[..., ch] - lo) / (hi - lo) * 255.0
    return np.clip(out, 0, 255).astype(np.uint8), True


class Detector:
    def __init__(self, model_path: str, conf: float = 0.3, nms_iou: float = 0.45, providers=("CPUExecutionProvider",)):
        if not os.path.isfile(model_path):
            raise ModelError("NOT_FOUND", "YOLOX model file not found (data/models/yolox-tiny/yolox_tiny.onnx)")
        import onnxruntime as ort
        self.sess = ort.InferenceSession(model_path, providers=list(providers))
        self.name = self.sess.get_inputs()[0].name
        self.conf, self.nms_iou = conf, nms_iou

    def infer_tile(self, tile: np.ndarray):
        """tile: (h<=416, w<=416, 3) uint8 BGR -> detections in tile pixels (letterboxed top-left, pad 114)."""
        canvas = np.full((INPUT, INPUT, 3), 114, np.uint8)
        h, w = tile.shape[:2]
        canvas[:h, :w] = tile
        x = canvas.transpose(2, 0, 1)[None].astype(np.float32)
        return decode(self.sess.run(None, {self.name: x})[0], self.conf, self.nms_iou)

    def detect(self, img: np.ndarray, overlap: float = 0.25):
        """Tile an (H, W, 3) BGR image into overlapping 416 px windows and merge. Boxes in image pixels."""
        H, W = img.shape[:2]; stride = int(INPUT * (1 - overlap))
        xs = list(range(0, max(W - INPUT, 0) + 1, stride)); ys = list(range(0, max(H - INPUT, 0) + 1, stride))
        if xs[-1] + INPUT < W: xs.append(W - INPUT)
        if ys[-1] + INPUT < H: ys.append(H - INPUT)
        allb = []
        for y0 in ys:
            for x0 in xs:
                for (a, b, c, d, s, cl) in self.infer_tile(img[y0:y0 + INPUT, x0:x0 + INPUT]):
                    allb.append((a + x0, b + y0, c + x0, d + y0, s, cl))
        if len(xs) * len(ys) == 1 or not allb:
            return allb
        bx = np.array([t[:4] for t in allb]); sc = np.array([t[4] for t in allb])
        return [allb[i] for i in nms(bx, sc, self.nms_iou)]


class Tracker:
    """Greedy IoU / centre-distance tracker (SORT-lite, no motion model). Ids are in-memory only."""

    def __init__(self, max_age=4, min_iou=0.1, max_shift=0.8):
        self.tracks, self.next_id, self.max_age, self.min_iou, self.max_shift = {}, 1, max_age, min_iou, max_shift

    def update(self, dets):
        pairs = []
        for tid, t in self.tracks.items():
            for di, d in enumerate(dets):
                v = iou(t["box"], d[:4])
                cx1, cy1 = (t["box"][0] + t["box"][2]) / 2, (t["box"][1] + t["box"][3]) / 2
                cx2, cy2 = (d[0] + d[2]) / 2, (d[1] + d[3]) / 2
                size = max(t["box"][2] - t["box"][0], t["box"][3] - t["box"][1], 1)
                dist = ((cx1 - cx2) ** 2 + (cy1 - cy2) ** 2) ** 0.5 / size
                if v >= self.min_iou or dist <= self.max_shift:
                    pairs.append((v - 0.05 * dist, tid, di))
        used_t, used_d, out = set(), set(), []
        for _, tid, di in sorted(pairs, reverse=True):
            if tid in used_t or di in used_d:
                continue
            used_t.add(tid); used_d.add(di); self.tracks[tid].update(box=dets[di][:4], age=0); out.append((tid, dets[di]))
        for di, d in enumerate(dets):
            if di not in used_d:
                self.tracks[self.next_id] = {"box": d[:4], "age": 0}; out.append((self.next_id, d)); self.next_id += 1
        for tid in list(self.tracks):
            if tid not in used_t and tid in self.tracks and self.tracks[tid]["age"] >= self.max_age:
                del self.tracks[tid]
            elif tid not in used_t:
                self.tracks[tid]["age"] += 1
        return out


NET_IN = ["-rw_timeout", "15000000", "-analyzeduration", "2000000", "-probesize", "1000000"]      # network sources: give up after 15 s of silence, don't over-analyse


def _is_net(video: str) -> bool:
    return video.startswith(("rtsp://", "http://", "https://"))


def probe(video: str):
    try:
        r = subprocess.run(["ffprobe", "-v", "error"] + (NET_IN if _is_net(video) else []) + [ "-select_streams", "v:0", "-show_entries", "stream=width,height", "-show_entries", "format=duration", "-of", "default=nw=1", video],
                           capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        raise ModelError("UPSTREAM_ERROR", "the stream did not answer within 30 s (camera/server too slow or down)")
    d = dict(line.split("=", 1) for line in r.stdout.split() if "=" in line)
    try:
        w, h = int(d["width"]), int(d["height"])
    except (KeyError, ValueError):
        raise ModelError("SCENARIO_INVALID", "cannot read the video (ffprobe failed)")
    try:
        dur = float(d.get("duration", "nan"))
    except ValueError:
        dur = float("nan")                     # live streams (HLS/RTSP) report duration=N/A: size is all we need
    return w, h, dur


def read_frames(video: str, fps: float, roi=None, scale: float = 1.0, start: float = 0.0, seconds: float | None = None, size=None):
    """Yield (t_seconds, frame BGR uint8) from a local file/stream via ffmpeg; roi = [x, y, w, h] in source pixels.
    `size=(W, H)` skips the extra ffprobe round trip when the caller already probed (each probe is a full connection to a possibly slow camera server)."""
    if not _is_net(video) and not os.path.isfile(video):
        raise ModelError("NOT_FOUND", "video file not found")
    W, H = size if size else probe(video)[:2]
    x, y, w, h = [int(v) for v in (roi or [0, 0, W, H])]
    if not (0 <= x and 0 <= y and w > 0 and h > 0 and x + w <= W and y + h <= H):
        raise ModelError("SCENARIO_INVALID", f"roi outside the {W}x{H} frame")
    sw, sh = max(8, int(w * scale) // 2 * 2), max(8, int(h * scale) // 2 * 2)
    cmd = ["ffmpeg", "-v", "error"] + (NET_IN if _is_net(video) else []) + ["-ss", str(start), "-i", video] + (["-t", str(seconds)] if seconds else []) + \
          ["-vf", f"fps={fps},crop={w}:{h}:{x}:{y},scale={sw}:{sh}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    n, size = 0, sw * sh * 3
    try:
        while True:
            buf = p.stdout.read(size)
            if len(buf) < size:
                break
            yield start + n / fps, np.frombuffer(buf, np.uint8).reshape(sh, sw, 3)
            n += 1
    finally:
        p.kill(); p.wait()


def analyze(video: str, model_path: str, cam_cfg: dict, roi=None, scale=1.0, fps=5.0, start=0.0, seconds=None, conf=0.3, pace=0.0, on_progress=None):
    """Detect + track vehicles, then aggregate with cctv.summarize. `cam_cfg` as in cctv (count line / queue zone in ROI-normalised coords).

    pace > 0 slows decoding to pace x real time (e.g. 1.0 simulates a live feed); on_progress(frame_t, stats) is called per frame.
    Returns {"observation", "stats"}; no frames, no track ids and no boxes are kept.
    """
    det = Detector(model_path, conf=conf)
    trk, frames, t_start, infer_ms, counts = Tracker(), [], time.time(), 0.0, []
    for t, img in read_frames(video, fps, roi, scale, start, seconds):
        t0 = time.time()
        dets = det.detect(img)
        infer_ms += (time.time() - t0) * 1000
        H, W = img.shape[:2]
        objs = [{"track": tid, "cls": d[5], "x": round(((d[0] + d[2]) / 2) / W, 4), "y": round(((d[1] + d[3]) / 2) / H, 4)} for tid, d in trk.update(dets)]
        frames.append({"t": round(t, 3), "objects": objs}); counts.append(len(objs))
        if on_progress:
            on_progress(t, {"frames": len(frames), "detections": len(objs), "elapsed": time.time() - t_start})
        if pace > 0:
            lag = (t - start + 1.0 / fps) * pace - (time.time() - t_start)
            if lag > 0:
                time.sleep(lag)
    if not frames:
        raise ModelError("SCENARIO_INVALID", "no frames decoded from the video")
    detections = {"cameraId": cam_cfg["cameraId"], "detector": {"name": MODEL_NAME, "version": MODEL_VERSION, "threshold": conf}, "frames": frames}
    obs = cctv.summarize(detections, cam_cfg)
    stats = {"frames": len(frames), "meanDetectionsPerFrame": round(sum(counts) / len(counts), 2), "maxDetectionsInFrame": max(counts), "msPerFrame": round(infer_ms / len(frames), 1),
             "uniqueTracks": len({o["track"] for f in frames for o in f["objects"]}), "fps": fps, "scale": scale, "roi": roi}
    return {"observation": obs, "stats": stats}


BOX_COLORS = {"car": (0, 200, 0), "truck": (0, 140, 255), "bus": (255, 0, 0), "motorcycle": (255, 0, 255)}


def draw_boxes(img, dets, t=2):
    """Draw detection rectangles in place (green car / orange truck / blue bus / magenta motorcycle). No text: no font library needed."""
    H, W = img.shape[:2]
    for (a, b, c, d, s, cl) in dets:
        col = BOX_COLORS[cl]
        x1, y1, x2, y2 = [int(max(0, min(v, lim - 1))) for v, lim in ((a, W), (b, H), (c, W), (d, H))]
        img[y1:y1 + t, x1:x2] = col; img[max(y2 - t, 0):y2, x1:x2] = col; img[y1:y2, x1:x1 + t] = col; img[y1:y2, max(x2 - t, 0):x2] = col
    return img


def preview_png(video: str, model_path: str, t: float, out_png: str, roi=None, scale=1.0, conf=0.3):
    """DEBUG: write one annotated frame as PNG so a person can check what the detector sees. (A frame leaves memory only here, on request.)"""
    det = Detector(model_path, conf=conf)
    t_, img = next(read_frames(video, 1.0, roi, scale, start=t, seconds=2))
    img = img.copy(); H, W = img.shape[:2]
    found = det.detect(img)
    draw_boxes(img, found)
    p = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-i", "-", "-frames:v", "1", out_png], input=img.tobytes(), capture_output=True, timeout=60)
    if p.returncode:
        raise ModelError("SCENARIO_INVALID", "could not write the preview PNG")
    return {"png": out_png, "detections": len(found)}


# ---------------------------------------------------------------- bundled demo (fixed server-side files only: the web API never takes a path)
import base64
import tempfile
import threading
import uuid

_DATA = os.path.join(os.path.dirname(__file__), "..", "..", "..", "data")
DEMO_VIDEO = os.path.abspath(os.path.join(_DATA, "video", "lake-shore-drive", "Lake_Shore_Drive_Traffic.webm"))
DEMO_MODEL = os.path.abspath(os.path.join(_DATA, "models", "yolox-tiny", "yolox_tiny.onnx"))
DEMO_ROI, DEMO_SCALE, DEMO_CONF = [820, 560, 320, 520], 2.0, 0.25
DEMO_CREDIT = "วิดีโอ “Lake Shore Drive Traffic.webm” โดย Sea Cow, Wikimedia Commons, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0) · โมเดล YOLOX (Megvii, Apache-2.0)"
_jobs: dict = {}
_jlock = threading.Lock()


def demo_info():
    ok = os.path.isfile(DEMO_VIDEO) and os.path.isfile(DEMO_MODEL)
    return {"available": ok, "credit": DEMO_CREDIT, "model": MODEL_NAME, "roi": DEMO_ROI, "scale": DEMO_SCALE, "threshold": DEMO_CONF,
            "kind": "drone/aerial footage of Lake Shore Drive, Chicago (moving camera) — NOT a fixed traffic CCTV and NOT Bangkok"}


def demo_start(seconds=24.0, fps=2.0, pace=0.0):
    if not demo_info()["available"]:
        raise ModelError("NOT_FOUND", "demo video/model not downloaded (data/video/lake-shore-drive, data/models/yolox-tiny)")
    if not (5 <= seconds <= 45 and 1 <= fps <= 4 and 0 <= pace <= 2):
        raise ModelError("SCENARIO_INVALID", "seconds 5-45, fps 1-4, pace 0-2")
    with _jlock:
        run = next((j for j in _jobs.values() if j["state"] == "running"), None)
        if run:
            return {"id": run["id"], "state": "running", "reused": True}
        jid = uuid.uuid4().hex[:10]
        job = {"id": jid, "state": "running", "frames": 0, "detections": 0, "series": [], "elapsed": 0.0, "seconds": seconds, "fps": fps, "result": None, "error": None}
        _jobs[jid] = job
        for k in list(_jobs)[:-5]:
            _jobs.pop(k, None)
    cfg = {"cameraId": "demo-drone-lakeshore", "edgeId": "demo", "countLine": [[0, 0.6], [1, 0.6]], "direction": "both", "binSeconds": 5}

    def progress(t, st):
        job["frames"], job["detections"], job["elapsed"] = st["frames"], st["detections"], round(st["elapsed"], 1)
        if len(job["series"]) < 3000:
            job["series"].append(st["detections"])

    def run_job():
        try:
            job["result"] = analyze(DEMO_VIDEO, DEMO_MODEL, cfg, roi=DEMO_ROI, scale=DEMO_SCALE, fps=fps, seconds=seconds, conf=DEMO_CONF, pace=pace, on_progress=progress)
            job["state"] = "done"
        except Exception as ex:                                           # never leak internals to the client
            job["error"] = ex.message if isinstance(ex, ModelError) else "analysis failed"; job["state"] = "error"
    threading.Thread(target=run_job, daemon=True).start()
    return {"id": jid, "state": "running", "reused": False}


def demo_status(jid):
    j = _jobs.get(jid)
    if not j:
        raise ModelError("NOT_FOUND", "job not found")
    out = {k: j[k] for k in ("id", "state", "frames", "detections", "elapsed", "seconds", "fps", "series", "error")}
    if j["result"]:
        out["stats"] = j["result"]["stats"]
        out["bins"] = [{"t0": b["t0"], "crossings": b["crossings"]} for b in j["result"]["observation"]["bins"]]
        out["labels"] = j["result"]["observation"]["labels"]
    return out


def demo_preview(t=4.0):
    if not demo_info()["available"]:
        raise ModelError("NOT_FOUND", "demo video/model not downloaded")
    if not 0 <= t <= 44:
        raise ModelError("SCENARIO_INVALID", "t must be within 0-44 seconds")
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "p.png")
        r = preview_png(DEMO_VIDEO, DEMO_MODEL, float(t), out, roi=DEMO_ROI, scale=DEMO_SCALE, conf=DEMO_CONF)
        with open(out, "rb") as f:
            b64 = base64.b64encode(f.read()).decode()
    return {"pngBase64": b64, "detections": r["detections"], "t": t, "credit": DEMO_CREDIT}


# ---------------------------------------------------------------- live annotated view (MJPEG) of the bundled demo
_live = {"state": "idle", "frames": 0, "detections": 0, "series": [], "elapsed": 0.0, "msPerFrame": 0.0}
_slock = threading.Lock()


def _jpeg(img, quality=6, shrink=2):
    H, W = img.shape[:2]
    p = subprocess.run(["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-i", "-", "-frames:v", "1", "-vf", f"scale=iw/{shrink}:ih/{shrink}",
                        "-q:v", str(quality), "-f", "image2", "-vcodec", "mjpeg", "-"], input=img.tobytes(), capture_output=True, timeout=30)
    if p.returncode or not p.stdout.startswith(b"\xff\xd8"):
        raise ModelError("SCENARIO_INVALID", "jpeg encoding failed")
    return p.stdout


def live_status():
    return dict(_live, series=list(_live["series"]))


def check_source(url) -> str:
    """Validate a user-supplied camera/stream URL (http, https or rtsp only; no files, no other schemes)."""
    import urllib.parse
    if not isinstance(url, str) or not 8 <= len(url) <= 1000 or any(c in url for c in "\r\n\x00 "):
        raise ModelError("SCENARIO_INVALID", "url must be a single http(s):// or rtsp:// address")
    u = urllib.parse.urlparse(url)
    if u.scheme not in ("http", "https", "rtsp") or not u.hostname:
        raise ModelError("SCENARIO_INVALID", "only http, https and rtsp stream addresses are accepted")
    return url


def iter_live(seconds=24.0, fps=2.0, pace=1.0, source=None):
    """Yield JPEG frames (YOLOX boxes drawn), paced to `pace` x real time. One viewer at a time. Frames are not stored.

    source=None: the bundled demo video (cropped ROI). source=URL: the user's own camera/stream (http/https/rtsp; MJPEG, HLS, RTSP...),
    whole frame scaled to <= 960 px wide, pace ignored (the stream itself is real time).
    """
    if source is not None:
        source = check_source(source)
    elif not demo_info()["available"]:
        raise ModelError("NOT_FOUND", "demo video/model not downloaded")
    if not os.path.isfile(DEMO_MODEL):
        raise ModelError("NOT_FOUND", "YOLOX model not downloaded")
    if not (5 <= seconds <= (180 if source else 45) and 1 <= fps <= 4 and 0 <= pace <= 2):
        raise ModelError("SCENARIO_INVALID", "seconds 5-45 (180 for a camera), fps 1-4, pace 0-2")
    if not _slock.acquire(blocking=False):
        raise ModelError("BUSY", "another live view is running; try again in a moment")
    try:
        det = Detector(DEMO_MODEL, conf=DEMO_CONF)
        _live.update(state="running", frames=0, detections=0, series=[], elapsed=0.0, msPerFrame=0.0, enhancedFrames=0)
        t0, infer = time.time(), 0.0
        if source:
            W, H, _ = probe(source)
            frames = read_frames(source, fps, None, min(1.0, 960.0 / W), 0.0, seconds, size=(W, H))
            pace = 0
        else:
            frames = read_frames(DEMO_VIDEO, fps, DEMO_ROI, DEMO_SCALE, 0.0, seconds)
        for t, img in frames:
            a = time.time()
            if source:
                img, applied = enhance(img)                     # hazy camera frames: contrast stretch only when needed (see enhance())
                _live["enhancedFrames"] += int(applied)
            dets = det.detect(img)
            infer += (time.time() - a) * 1000
            img = draw_boxes(img.copy(), dets, t=3)
            jpg = _jpeg(img)
            n = _live["frames"] + 1
            _live.update(frames=n, detections=len(dets), elapsed=round(time.time() - t0, 1), msPerFrame=round(infer / n, 1))
            if len(_live["series"]) < 3000:
                _live["series"].append(len(dets))
            yield jpg
            if pace > 0:
                lag = (t + 1.0 / fps) * pace - (time.time() - t0)
                if lag > 0:
                    time.sleep(lag)
        _live["state"] = "done"
    finally:
        if _live["state"] == "running":
            _live["state"] = "stopped"
        _slock.release()
