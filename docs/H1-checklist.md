# H1: ตั้ง repo วันแข่ง (Head)

อยู่ในแผน `plan/tn-4h-plan3.md` งาน HD1 · ทุกคำสั่ง Head รันเอง

## ก่อนวันแข่ง
- [ ] ถามกรรมการ: ใช้สถิติกล้อง OTP และประวัติเหตุ iTIC ใน `data/` ได้ไหม (ถ้าไม่ได้ให้ลบก่อน `git add`), เปิดวิดีโอสำรองได้ไหม
- [ ] ยืนยันสิทธิ์ประมวลผลภาพกล้อง iTIC และเก็บหลักฐานไว้
- [ ] ทุกเครื่องติดตั้ง Python 3.12, `uv`, Node, ffmpeg
- [ ] เตรียมไฟล์แผนที่ `data/city/download/thailand-latest.osm.pbf` ลง USB (ไม่เข้า git)
- [ ] เตรียมช่องเมือง 3D `data/landmarks3d/landmarks/g-*.json` ลง USB (ราว 300 MB ไม่เข้า git)
- [ ] ตรวจว่าเซิร์ฟเวอร์โมเดลเปิด และมีผู้ให้บริการสำรอง
- [ ] ซ้อมโดยคัดลอกโฟลเดอร์นี้ไปที่อื่นแล้วลองคำสั่ง **อย่า push และอย่าใช้ repo ที่จะส่งจริง**
- [ ] **ห้ามสร้าง repo บน GitHub ล่วงหน้า** (การติ๊ก Add README สร้าง commit ทันที)

## วันแข่ง หลัง 09:45
ดูวันและเวลาบนเครื่องก่อน เวลา commit มาจากนาฬิกาเครื่อง

```bash
cd <ที่อยู่>/TF-NX-AI
date                                  # ต้องเป็นวันแข่ง และหลัง 09:45
ls -a | grep -x .git                  # ต้องไม่มีผลลัพธ์
git init -b main
git add -A
bash scripts/check-before-commit.sh   # ต้องขึ้น "ผ่าน"
git commit -m "baseline: pre-built data, components and documents"
```

สร้าง repo **เปล่า** บน GitHub แล้ว

```bash
git remote add origin <URL ของ repo ใหม่>
git push -u origin main
```

## หลัง push (ภายใน 0:20)
- [ ] เชิญสมาชิกเข้า repo และให้ทุกคน clone
- [ ] บันทึกงานที่ทำมาก่อนและอยู่ใน baseline จริง (ตัดรหัสที่ยังไม่มีออก):
      `for t in BE1 BE2 BE3 BE4 HD2 HD3 FE1 FE2 UX1; do python3 scripts/task.py done $t --name Head; done`
- [ ] ล็อก `contract/API.md` กับทีม แล้ว `python3 scripts/task.py claim HD1 --name <ชื่อ>`
- [ ] ให้ทุกคนเปิด session AI แล้วพิมพ์ `อ่าน AGENTS.md แล้วทำ <รหัสงาน> เริ่มได้เลย`
- [ ] ส่งค่าลับผ่าน password manager หรือ USB ห้ามส่งในแชต ใส่ใน `backend/.env` ของแต่ละเครื่อง
- [ ] ส่ง USB ไฟล์แผนที่ต่อให้ BE
- [ ] push สิ่งที่แก้ใน HD1 แล้วปิดงาน: `python3 scripts/task.py done HD1` (ถ้าไม่ปิด จะจองงานถัดไปไม่ได้)

## ห้าม
- commit ก่อน 09:45
- คัดลอก `.git` จาก repo เก่า, cherry-pick หรือ merge จาก repo เก่า
- commit `.env`, `data/city/`
- commit ข้อมูลผลลัพธ์ที่แต่งขึ้นหรือ hardcode

## บอกกรรมการตามจริง
commit baseline คือของที่มีก่อน commit หลังจากนั้นคืองานวันแข่ง
