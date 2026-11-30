// ข้อความของแผนที่ (คอมโพเนนต์ใน ui/ มีข้อความของตัวเองใน ui/strings.th.ts)
export const MAP_TEXT = {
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
