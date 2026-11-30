"""ตัวเชื่อม Dijkstra สำหรับ tn/modules/maps.py (งาน BE1)

ส่วนที่เป็น stub: มีเฉพาะการหาเส้นทางสั้นสุด ข้ามช่วงที่ restriction เป็น
`hard_exclude` ยังไม่มีการจำลองจราจรหรือตรวจความถูกต้องของกราฟ
"""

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
