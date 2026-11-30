# Component ที่เขียนเองหรือใช้นอกคลัง

เจ้าของ: UX/UI รายการใหม่ให้เพิ่มต่อท้ายตาราง พร้อมเหตุผล

| ส่วน | ใช้อะไร | เหตุผล |
|---|---|---|
| แผนที่ (`frontend/src/map`) | `react-map-gl/maplibre` ตรง ไม่ใช้ `Map` ของคลัง | `Map` ของคลังวาดเส้นเส้นทางและเลือกจุดแจ้งเหตุแบบที่ระบบต้องการไม่ได้ จึงใช้ `MapPanel` ที่ห่อ react-map-gl แล้ววาดผ่าน `Source`, `Layer`, `Marker` เป็น children และใช้ `MapControls` กับ `AttributionBar` จากคลังต่อ |
| การสลับหน้าผู้ใช้และเจ้าหน้าที่ (`screens/view-switch.tsx`) | `Button` ของคลังสองปุ่มพร้อม `aria-pressed` | ยังไม่มี router ใน UX1 คลังไม่มี component สลับมุมมอง และ `TabBar` ใช้สลับหน้าของผู้ใช้เท่านั้น |
| ลิงก์เมนู (`screens/no-nav-link.tsx`) | `linkComponent` ที่ไม่พาไปหน้าอื่น | `TabBar`, `TopBar` และ `Header` ต้องการลิงก์ ใน UX1 ยังไม่มีหน้าปลายทาง จะแทนด้วย router ใน UX2 |

## ปัญหาที่ทราบ
- `MapBottomSheet` ยังบังแถบ attribution และ `TabBar` บนมือถือ ตรวจและแก้ตอนทำ FE8
