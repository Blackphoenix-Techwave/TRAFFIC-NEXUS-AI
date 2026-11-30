# ตัวเชื่อมสำหรับ `data/modules` (งาน B1)

ทดลองแล้วเฉพาะการ import โมดูล และต่อ cache แผนที่ → กราฟถนน → หาเส้นทาง `require_valid` เป็น stub ที่ยังไม่ตรวจอะไร

`tn/schema.py`

```python
SCHEMA_VERSION = 1
RESTRICTIONS = ("none", "soft_avoid", "hard_exclude")


class ModelError(Exception):
    def __init__(self, code, message="", details=None):
        super().__init__(message, (details or [])[:3])
        self.code = code
        self.message = message


def require_valid(x):
    return x
```

`tn/sim.py` (Dijkstra ที่ `data/modules/maps.py` เรียกผ่าน `..sim`)

```python
import heapq


def shortest_path(g, src, dst, cost):
    best, queue = {src: 0.0}, [(0.0, src, [])]
    while queue:
        d, node, path = heapq.heappop(queue)
        if node == dst:
            return path
        if d > best.get(node, 1e18):
            continue
        for eid in g.adj.get(node, []):
            e = g.edges[eid]
            if e["restriction"] == "hard_exclude":
                continue
            nd = d + cost(eid)
            if nd < best.get(e["to"], 1e18):
                best[e["to"]] = nd
                heapq.heappush(queue, (nd, e["to"], path + [eid]))
    return None
```
