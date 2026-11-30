// NFR6.2/NFR6.3: ด่านเดียวสำหรับ URL จากข้อมูลภายนอก คืน string ที่ปลอดภัยหรือ null (ผู้เรียกใช้ค่าที่คืน ไม่ใช้ raw ต่อ)
export type SafeUrlKind = "media" | "link";

// ข้อเสนอ: ต้องตรงกับ route ที่ U10 และ U12 เปิดจริง แก้ที่นี่ที่เดียวถ้าต่างกัน
export const MEDIA_PATH_PREFIX = "/api/v1/cameras/";
export const DEV_MEDIA_PATH_PREFIX = "/dev-media/";

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

export function safeUrl(raw: string, kind: SafeUrlKind): string | null {
  if (typeof raw !== "string" || raw === "") return null;
  // ขั้น 1: อักขระควบคุม ช่องว่างหน้าหลัง หรือ backslash
  if (CONTROL_CHARS.test(raw) || raw !== raw.trim() || raw.includes("\\")) return null;
  // ขั้น 2: path ภายในแอป (เฉพาะสื่อ) ตรวจ prefix หลัง normalize
  if (raw.startsWith("/") && raw[1] !== "/") {
    if (kind !== "media") return null;
    let u: URL;
    try {
      u = new URL(raw, window.location.origin);
    } catch {
      return null;
    }
    if (u.origin !== window.location.origin) return null;
    const ok =
      u.pathname.startsWith(MEDIA_PATH_PREFIX) ||
      (import.meta.env.DEV && u.pathname.startsWith(DEV_MEDIA_PATH_PREFIX));
    return ok ? `${u.pathname}${u.search}` : null;
  }
  if (raw.startsWith("/")) return null;
  // ขั้น 3: URL ภายนอก ไม่มี base (สตริงสัมพัทธ์โยน error)
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username !== "" || u.password !== "") return null;
  return u.href;
}
