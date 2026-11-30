# BE1: ตัวเชื่อมโมดูลเดิม (10 นาที)

**ไฟล์:** `backend/pyproject.toml`, `backend/uv.lock`, `backend/tn/schema.py`, `backend/tn/sim.py`, `backend/tn/modules/**`
**เสร็จเมื่อ:** import โมดูลผ่าน · **คนรอ:** HD2, HD3, BE2

## ต้องทำ
- `pyproject.toml`: Python 3.12 · `fastapi`, `uvicorn`, `pydantic>=2`, `osmium`, `numpy`, `onnxruntime` · dev: `pytest`, `httpx` · pytest หาโค้ดจาก `backend/` และเทสใน `tests/`
- คัดลอก `data/modules` (โมดูลเดิมของทีม มีใน repo) ไปเป็น `backend/tn/modules` โดยไม่แก้เนื้อหา
- เขียน `tn/schema.py` และ `tn/sim.py` ให้โมดูลเหล่านั้น import ได้ อ่านจากโค้ดของโมดูลว่าเรียกอะไร
  - `schema`: `SCHEMA_VERSION`, `RESTRICTIONS`, `ModelError(code, message, details)` มี `.code` และ `.message`, `require_valid`
  - `sim`: `shortest_path(g, src, dst, cost)` แบบ Dijkstra ข้ามช่วงที่ `hard_exclude`
  - ส่วนที่เป็น stub ต้องเขียนบอกไว้ในโค้ดว่ายังไม่ตรวจอะไร
- `tn/__init__.py` เป็นของ Head ถ้าไม่มีให้ถามก่อนสร้าง

## ตรวจ
`uv run python -c "import tn.modules.osm, tn.modules.maps, tn.modules.itic, tn.modules.ai"`
