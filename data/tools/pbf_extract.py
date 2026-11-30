#!/usr/bin/env python3
"""Cut one or many tiles out of an OpenStreetMap .pbf (e.g. Geofabrik thailand-latest) into the same JSON the Overpass query returns, so build_district.py
needs no change:  tools/cache/<id>.osm.v6.json.   Stdlib only (own tiny protobuf + zlib reader; no osmium).

    python3 tools/pbf_extract.py thailand.osm.pbf g-18-32 [g-18-31 ...]

Two sequential passes over the file: (1) nodes -> coordinates of every node inside the union of the tile boxes (+300 m margin) and the tagged nodes we want;
(2) ways and relations touching those nodes, filtered with the same tag rules as the Overpass query in build_district.py. A way is cut at the margin
(nodes beyond it are missing), which is harmless for buildings (small) and roads (they end at the tile edge anyway).
Memory: only nodes inside the boxes are kept.
"""
import json
import os
import struct
import sys
import time
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_district as bd  # noqa: E402

MARGIN = 0.003
HW = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "service"}
AMEN = {"cafe", "restaurant", "fast_food", "bank", "pharmacy", "atm", "bar", "food_court", "bakery", "ice_cream"}


def varint(b, i):
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        if c < 0x80:
            return r, i
        s += 7


def fields(b):
    """yield (field number, wire type, value) of one protobuf message (value = int or bytes)."""
    i, n = 0, len(b)
    while i < n:
        k, i = varint(b, i)
        f, w = k >> 3, k & 7
        if w == 0:
            v, i = varint(b, i)
        elif w == 2:
            ln, i = varint(b, i)
            v = b[i:i + ln]
            i += ln
        elif w == 1:
            v = b[i:i + 8]
            i += 8
        elif w == 5:
            v = b[i:i + 4]
            i += 4
        else:
            raise ValueError("wire type %d" % w)
        yield f, w, v


def packed(b, signed=False, delta=False):
    out, i, n, acc = [], 0, len(b), 0
    while i < n:
        v, i = varint(b, i)
        if signed:
            v = (v >> 1) ^ -(v & 1)
        if delta:
            acc += v
            v = acc
        out.append(v)
    return out


def blobs(path):
    with open(path, "rb") as f:
        while True:
            h = f.read(4)
            if len(h) < 4:
                return
            hl = struct.unpack(">I", h)[0]
            kind = size = None
            for fn, _, v in fields(f.read(hl)):
                if fn == 1:
                    kind = v.decode()
                elif fn == 3:
                    size = v
            raw = f.read(size)
            if kind != "OSMData":
                continue
            data = None
            for fn, _, v in fields(raw):
                if fn == 1:
                    data = v
                elif fn == 3:
                    data = zlib.decompress(v)
            yield data


def block(data):
    """-> (strings, groups, gran, latoff, lonoff)"""
    st, groups, gran, lo, lno = [], [], 100, 0, 0
    for fn, _, v in fields(data):
        if fn == 1:
            st = [x for f2, _, x in fields(v) if f2 == 1]
        elif fn == 2:
            groups.append(v)
        elif fn == 17:
            gran = v
        elif fn == 19:
            lo = v
        elif fn == 20:
            lno = v
    return [s.decode("utf-8", "replace") for s in st], groups, gran, lo, lno


def wanted_node(t):
    return (t.get("railway") == "station" or t.get("public_transport") == "station" or t.get("natural") == "tree" or t.get("highway") in ("traffic_signals", "bus_stop")
            or "shop" in t or t.get("amenity") in AMEN or "memorial" in t or t.get("tourism") == "attraction")


def wanted_way(t):
    hw = t.get("highway")
    return ("building" in t or "building:part" in t or (hw and t.get("bridge")) or (t.get("railway") and t.get("bridge")) or hw in HW or t.get("natural") in ("water", "tree_row"))


def extract(pbf, ids, keep=True):
    boxes, real = {}, {}
    for i in ids:
        sp = bd.load_spec(i)
        w, s, e, n = sp["bbox"]
        boxes[i] = (w - MARGIN, s - MARGIN, e + MARGIN, n + MARGIN)
        real[i] = (w, s, e, n)

    G = bd.GRID
    cell = {}
    for i in ids:
        if i.startswith("g-"):
            _, c, r = i.split("-")
            cell[(int(c), int(r))] = i
    others = [i for i in ids if not i.startswith("g-")]
    ulo = min(b[0] for b in boxes.values()); uhi = max(b[2] for b in boxes.values()); vlo = min(b[1] for b in boxes.values()); vhi = max(b[3] for b in boxes.values())

    def which(lon, lat):
        if not (ulo <= lon <= uhi and vlo <= lat <= vhi):
            return []
        c, r = int((lon - G["lon0"]) // G["dlon"]), int((lat - G["lat0"]) // G["dlat"])       # grid tiles: look only at the 3x3 cells around (margin < one tile)
        out = []
        for dc in (-1, 0, 1):
            for dr in (-1, 0, 1):
                i = cell.get((c + dc, r + dr))
                if i:
                    b = boxes[i]
                    if b[0] <= lon <= b[2] and b[1] <= lat <= b[3]:
                        out.append(i)
        return out + [i for i in others if boxes[i][0] <= lon <= boxes[i][2] and boxes[i][1] <= lat <= boxes[i][3]]

    t0 = time.time()
    coords, nodes_out = {}, {i: [] for i in ids}
    ways, rels = {}, []
    for data in blobs(pbf):
        st, groups, gran, lao, lno = block(data)
        for g in groups:
            for fn, _, v in fields(g):
                if fn == 2:                                                  # dense nodes
                    ids_, lats, lons, kv = [], [], [], []
                    for f2, _, x in fields(v):
                        if f2 == 1:
                            ids_ = packed(x, True, True)
                        elif f2 == 8:
                            lats = packed(x, True, True)
                        elif f2 == 9:
                            lons = packed(x, True, True)
                        elif f2 == 10:
                            kv = packed(x)
                    k = 0
                    for j, nid in enumerate(ids_):
                        tags = {}
                        if kv:
                            while kv[k] != 0:
                                tags[st[kv[k]]] = st[kv[k + 1]]
                                k += 2
                            k += 1
                        lat, lon = 1e-9 * (lao + gran * lats[j]), 1e-9 * (lno + gran * lons[j])
                        hit = which(lon, lat)
                        if hit:
                            coords[nid] = (lat, lon)
                            if tags and wanted_node(tags):
                                for i in hit:
                                    if not (real[i][0] <= lon <= real[i][2] and real[i][1] <= lat <= real[i][3]):
                                        continue                      # Overpass semantics: tagged nodes only inside the real tile box
                                    nodes_out[i].append({"type": "node", "id": nid, "lat": lat, "lon": lon, "tags": tags})
                elif fn == 3:                                                # way
                    wid, keys, vals, refs = 0, [], [], []
                    for f2, _, x in fields(v):
                        if f2 == 1:
                            wid = x
                        elif f2 == 2:
                            keys = packed(x)
                        elif f2 == 3:
                            vals = packed(x)
                        elif f2 == 8:
                            refs = packed(x, True, True)
                    tags = {st[a]: st[b] for a, b in zip(keys, vals)}
                    if any(r in coords for r in refs):
                        ways[wid] = (tags, refs)
                elif fn == 4:                                                # relation
                    rid, keys, vals, roles, mems, types = 0, [], [], [], [], []
                    for f2, _, x in fields(v):
                        if f2 == 1:
                            rid = x
                        elif f2 == 2:
                            keys = packed(x)
                        elif f2 == 3:
                            vals = packed(x)
                        elif f2 == 8:
                            roles = packed(x)
                        elif f2 == 9:
                            mems = packed(x, True, True)
                        elif f2 == 10:
                            types = packed(x)
                    tags = {st[a]: st[b] for a, b in zip(keys, vals)}
                    if "building" in tags:
                        rels.append((rid, tags, [(st[r], m, t) for r, m, t in zip(roles, mems, types)]))
    print("read %s in %.0fs: %d nodes kept, %d ways, %d building relations" % (pbf, time.time() - t0, len(coords), len(ways), len(rels)))

    def geom(refs):
        return [{"lat": coords[r][0], "lon": coords[r][1]} for r in refs if r in coords]

    out = {i: {"version": 0.6, "generator": "pbf_extract.py", "elements": nodes_out[i]} for i in ids}
    for wid, (tags, refs) in ways.items():
        if not wanted_way(tags):
            continue
        g = geom(refs)
        if len(g) < 2:
            continue
        for i in [k for k in ids if any(real[k][0] <= p["lon"] <= real[k][2] and real[k][1] <= p["lat"] <= real[k][3] for p in g)]:      # ways that touch the real box (as Overpass bbox)
            out[i]["elements"].append({"type": "way", "id": wid, "nodes": refs, "geometry": g, "tags": tags})
    for rid, tags, mem in rels:
        ms = []
        for role, mid, typ in mem:
            if typ == 1 and mid in ways:
                g = geom(ways[mid][1])
                if g:
                    ms.append({"type": "way", "ref": mid, "role": role, "geometry": g})
        if not ms:
            continue
        for i in [k for k in ids if any(real[k][0] <= q["lon"] <= real[k][2] and real[k][1] <= q["lat"] <= real[k][3] for m in ms for q in m["geometry"])]:
            out[i]["elements"].append({"type": "relation", "id": rid, "members": ms, "tags": tags})
    for i in ids:
        cache = os.path.join(bd.ROOT, "tools", "cache", i + ".osm.v6.json")
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(out[i], f, ensure_ascii=False)
        print(i, len(out[i]["elements"]), "elements ->", cache)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    extract(sys.argv[1], sys.argv[2:])
