# เทคโนโลยี

| ชั้น | เลือกใช้ |
|---|---|
| Backend | Python 3.12, FastAPI, Pydantic v2 (modular monolith โปรเซสเดียว) |
| AI | โมเดลภาษาผ่าน API แบบ OpenAI-compatible (ตั้งค่าใน `backend/.env`) |
| Frontend | TypeScript, React 18, Vite 5, MapLibre GL 4, Tailwind CSS 4, shadcn/ui (Radix) |
| แผนที่พื้นหลัง | OpenFreeMap |
| แพ็กเกจ | uv (Python), npm (Node 20+) |
| ทดสอบ | pytest, Vitest |
| นับรถจากกล้อง | YOLOX-tiny (ONNX), ffmpeg |

- รัน backend บน container: `docker compose up --build` (ใน container bind `0.0.0.0:8765`, `backend/.env` เป็น env_file, mount `./data` ไปที่ `/app/data`) จำกัดเฉพาะเครื่องตัวเองด้วย `TN_PUBLISH_HOST=127.0.0.1`
- Frontend คุยกับ backend ผ่าน REST ที่ `/api` ตามสัญญา `docs/contract/API.md`
- ห้ามอ่านหรือพิมพ์ไฟล์ `.env` และห้ามใส่ key ในโค้ด
- ใช้ component ใน `frontend/src/ui` ก่อนเขียนใหม่ ถ้าเขียนใหม่ให้จดเหตุผลใน `docs/components.md`
- ก่อน commit รัน `python3 scripts/task.py check` และ `bash scripts/check-before-commit.sh`

กติกาการรับงานและการส่งงาน: #[[file:AGENTS.md]]
