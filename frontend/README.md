# frontend (ยังไม่มีโค้ดแอป)

| โฟลเดอร์ / ไฟล์ | เจ้าของ |
|---|---|
| ไฟล์ตั้งค่า (`package.json`, `vite.config.ts`, `tsconfig.json`), `src/map/`, `src/ui/`, `src/hooks/`, `src/strings.ts` | FE |
| `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/screens/` | UX/UI |
| `src/api/app.ts` | Head |

รายการไฟล์ต่องานอยู่ใน `../docs/tasks/tasks.json` (ดูด้วย `python3 scripts/task.py show <รหัส>`)

## คลัง component เดิม: `src/ui/`
ใช้ผ่าน `src/ui/index.ts` ใช้ของในนี้ก่อนเสมอ

มีไฟล์ประกอบที่คลังอ้างถึง: `src/strings.ts`, `src/api/types.ts`, `src/api/generated/schema.ts`, `src/hooks/useAttribution.ts`

งาน FE1 ต้องทำก่อน build ผ่าน:
- สร้าง `package.json`: React 18, Vite 5, TypeScript, Tailwind CSS 4, `@tailwindcss/vite`, `tw-animate-css`, `radix-ui`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `sonner`, `vaul`, `next-themes`, `maplibre-gl` 4, `react-map-gl`, `hls.js`
- ตั้ง alias `@` → `src`
- `useAttribution.ts` อ้าง `src/api/client` ซึ่งยังไม่มี ให้เขียน client หรือปรับ hook
- `src/ui/data/` (ตารางข้อมูล) ต้องใช้ MUI ถ้าไม่ใช้ให้ลบและเอา export ออกจาก `index.ts` และ `result-components.ts`
- เทสต์ใน `src/ui/**/__tests__/` ต้องมี test helper เพิ่มจึงจะรันได้

ไม่ได้นำโฟลเดอร์ `dev/` (หน้าตัวอย่างพร้อมข้อมูลแต่ง) และเทสต์ 2 ไฟล์ที่อ้างถึงมาด้วย

