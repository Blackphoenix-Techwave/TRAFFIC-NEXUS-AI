import { safeUrl } from "./safe-url";

// ลิงก์ที่คอมโพเนนต์รับจากภายนอก: path ภายในแอป (ขึ้นต้น "/" ตัวเดียว) หรือ URL https ที่ผ่าน safeUrl
// ไม่ผ่านทั้งสองแบบ คืน null แล้วผู้เรียกแสดงเป็นข้อความ (NFR6.2, NFR6.3)
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u001f\u007f-\u009f\s\\]/;

export interface ResolvedHref {
  href: string;
  external: boolean;
}

export function resolveHref(raw: string | undefined | null): ResolvedHref | null {
  if (typeof raw !== "string" || raw === "") return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return BAD.test(raw) ? null : { href: raw, external: false };
  }
  const safe = safeUrl(raw, "link");
  return safe ? { href: safe, external: true } : null;
}
