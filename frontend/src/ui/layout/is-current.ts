/**
 * ลิงก์นี้คือหน้าปัจจุบันหรือไม่ (ใช้คำนวณ aria-current="page")
 * "/" ตรงเฉพาะ "/" ส่วน path อื่นตรงทั้ง path หรือเป็นหน้าย่อยของมัน (เช่น /report/detail อยู่ใต้ /report)
 * ตัด query และ hash ออกก่อนเทียบ
 */
export function isCurrent(pathname: string, href: string): boolean {
  const clean = (v: string) => v.split(/[?#]/, 1)[0] || "/";
  const p = clean(pathname);
  const h = clean(href);
  if (h === "/") return p === "/";
  return p === h || p.startsWith(`${h}/`);
}
