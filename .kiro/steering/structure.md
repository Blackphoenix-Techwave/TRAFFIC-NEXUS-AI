# โครงสร้าง repository

```text
.
├── README.md      # ภาพรวม สถาปัตยกรรม วิธีเริ่มใช้งาน
├── AGENTS.md      # กติกาสำหรับ AI และวิธีรับงาน
├── docker-compose.yml  # รัน backend บน container (bind 0.0.0.0, พอร์ต 8765)
├── backend/       # FastAPI + Dockerfile (รอสร้างโค้ด ดู backend/README.md)
├── frontend/src/
│   ├── ui/        # คลัง component ของทีม
│   └── map/       # หน้าจอส่วนแผนที่ (รอสร้าง)
├── data/
│   ├── modules/   # โมดูล Python เดิม: แผนที่ เส้นทาง iTIC AI กล้อง
│   ├── city/      # แผนที่และกราฟถนน (ไม่เข้า git)
│   ├── osm-cache/, otp_66_05/, itic-history/, calendar/
│   ├── landmarks3d/, models/, video/, design-system-ui/, tools/
├── docs/
│   ├── plan/      # แผนรายคน: plan-Head, plan-BE, plan-FE, plan-UX
│   ├── contract/  # สัญญา API (API.md)
│   ├── spec/      # เอกสารออกแบบเดิม
│   ├── tasks/     # รายการงานที่สคริปต์ใช้
│   └── DATA-SOURCES.md
└── scripts/       # task.py และ check-before-commit.sh
```

## ส่วนประกอบและเจ้าของ

| ส่วน | เจ้าของ |
|---|---|
| Trips และ Allocator, AI Distribution | Head (HD) |
| City, Context, Vision | BE |
| Web: แผนที่ | FE |
| Web: หน้าจอ | UX/UI |

- ถ้าต้องแก้ไฟล์ของคนอื่นหรือสัญญา API ห้ามแก้เอง ให้บอกคนว่าต้องคุยกับเจ้าของ
- `docs/spec/` เป็นการออกแบบเก่า ถ้าขัดกับ README แผน หรือสัญญา API ให้ยึดสามอย่างหลัง
- ในแผน path `kiro/data/modules/` = `data/modules/`, `kiro/web/src/ui/` = `frontend/src/ui/`, `kiro/aidlc/` = `docs/spec/`
