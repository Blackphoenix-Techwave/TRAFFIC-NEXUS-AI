import { useSyncExternalStore } from "react";
// router แบบเล็กสำหรับหน้าที่ทำแล้ว (ยังไม่มี react-router ในรายการ dependency ของ FE1)
// path ที่ยังไม่มีหน้าจริงจะไม่พาไป เหมือน NoNavLink ของ UX1
export const ROUTE_PATHS = ["/", "/route", "/search", "/report"] as const;
export function isKnownPath(path: string): boolean {
  return (ROUTE_PATHS as readonly string[]).includes(path);
}
export function navigate(to: string): void {
  window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}
