// ข้อความของแผนที่ (คอมโพเนนต์ใน ui/ มีข้อความของตัวเองใน ui/strings.th.ts)
export const MAP_TEXT = {
  // ข้อความ attribution ของ Open-Meteo (src/strings.ts ยังไม่มี และงานแผนที่แก้ไฟล์นั้นไม่ได้)
  openMeteo: "ข้อมูลอากาศ: Open-Meteo (CC-BY 4.0)",
  tiles: {
    primary: "OpenFreeMap © OpenMapTiles ข้อมูลจาก OpenStreetMap",
    fallback: "ไทล์แผนที่: © OpenStreetMap contributors",
    none: "ไม่ได้แสดงไทล์แผนที่",
  },
  basemap: {
    loadingPrimary: "กำลังโหลดแผนที่",
    primary: null,
    fallback: "แผนที่หลักใช้ไม่ได้ จึงใช้แผนที่สำรอง (OpenStreetMap)",
    blank: "โหลดพื้นหลังแผนที่ไม่ได้ กำลังแสดงพื้นว่าง",
  },
  retry: "ลองโหลดแผนที่ใหม่",
  location: {
    locating: "กำลังหาตำแหน่งของคุณ",
    denied: "ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เปิดสิทธิ์ในเบราว์เซอร์แล้วกดใหม่",
    unavailable: "หาตำแหน่งไม่ได้ในขณะนี้",
    timeout: "หาตำแหน่งใช้เวลานานเกินไป ลองใหม่อีกครั้ง",
    unsupported: "เบราว์เซอร์นี้ไม่รองรับการหาตำแหน่ง",
  },
} as const;
// ข้อความของชั้นเส้นทางและการ์ดเส้นทาง (FE3)
export const ROUTE_TEXT = {
  listLabel: "เส้นทางผู้สมัคร",
  layersLabel: "เส้นทางบนแผนที่",
  assigned: "เส้นที่ระบบจัดให้",
  assignedBadge: "★ ระบบจัดให้",
  modelNote: "ประมาณจากแบบจำลอง",
  km: "กม.",
  share: "สัดส่วน",
  shareAppliedPrefix: "จัดจริง",
  zeroShare: "ไม่ได้รับการจัด",
  noShare: "ไม่มีสัดส่วน",
  notDistributed: "ระบบ AI ใช้ไม่ได้ จึงให้เส้นที่เร็วที่สุดและไม่ได้กระจายเส้นทาง",
  selectHint: "เลือกดูได้ ไม่เปลี่ยนเส้นที่ระบบจัดให้",
  pickPrefix: "ดูเส้น",
} as const;
// ข้อความของหมุดเหตุและการเลือกจุดแจ้ง (FE4)
export const INCIDENT_TEXT = {
  layerLabel: "หมุดเหตุบนแผนที่",
  source: { itic: "iTIC", user: "ผู้ใช้" },
  confirmed: "ยืนยันแล้ว",
  pending: "รอยืนยัน",
  userKind: "รายงานจากผู้ใช้",
  pickedLabel: "จุดที่เลือกแจ้งเหตุ",
  nearPrefix: "ใกล้",
  useCenter: "ใช้จุดกลางแผนที่",
  centerMark: "จุดกลางแผนที่",
  outOfArea: "จุดนี้อยู่นอกพื้นที่บริการ เลือกจุดในกรุงเทพฯ และปริมณฑล",
} as const;
// ข้อจำกัดของข้อมูลที่ต้องบอกผู้ใช้ทุกหน้าที่มีแผนที่ (FE8)
export const LIMITS_TEXT = {
  label: "ข้อจำกัดของข้อมูล",
  items: [
    "ไม่มีความเร็วจราจรสดทั้งเมือง",
    "นับเฉพาะทริปที่ขอผ่านแอปนี้",
    "ห้ามใช้ขณะขับรถ",
  ],
} as const;
