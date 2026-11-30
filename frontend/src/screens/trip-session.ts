// เก็บเฉพาะ tripId ใน sessionStorage ห้ามเก็บพิกัด (UX2 ข้อ 4)
const KEY = "tn-trip-id";
export function saveTripId(tripId: string): void {
  try {
    sessionStorage.setItem(KEY, tripId);
  } catch {
    // ใช้ sessionStorage ไม่ได้ (โหมดส่วนตัวหรือเต็ม): ข้ามไป แอปทำงานต่อได้
  }
}
export function loadTripId(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function clearTripId(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ข้าม
  }
}
