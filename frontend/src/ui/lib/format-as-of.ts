// รูปแบบเวลาข้อมูลของโปรเจกต์ (ย้ายจาก StatusBadge ของ U1) คืนสตริงว่างเมื่อแปลงไม่ได้
export function formatAsOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("th-TH", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  });
}

// เวลาสั้น "10:42" ตามเวลาไทย ใช้ในป้ายแบบย่อและ aria-label
export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Bangkok",
  });
}
