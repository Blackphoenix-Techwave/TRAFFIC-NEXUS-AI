// ข้อความของหน้าจอที่ UX1 เพิ่ม (ข้อความของคลังอยู่ใน src/ui/strings.th.ts)
export const SCREEN_STRINGS = {
  viewSwitch: { label: "สลับหน้า", user: "ผู้ใช้", staff: "เจ้าหน้าที่" },
  user: { sheetTitle: "เส้นทางของคุณ", sheetEmpty: "ยังไม่ได้ขอเดินทาง" },
  staff: {
    title: "เจ้าหน้าที่",
    heading: "ภาพรวมการกระจายเส้นทาง",
    empty: "หน้านี้จะแสดงสัดส่วนการกระจายและปุ่มหยุดการกระจาย",
  },
} as const;
