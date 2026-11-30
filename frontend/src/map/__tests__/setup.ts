// setup กลางของ Vitest (อ้างใน vite.config.ts)
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// maplibre-gl จริงต้องใช้ WebGL และ URL.createObjectURL ซึ่ง jsdom ไม่มี เหลือเฉพาะส่วนที่เรียกตอนนำเข้า
vi.mock("maplibre-gl", () => ({ default: { addProtocol: vi.fn() } }));

afterEach(() => {
  cleanup();
});

// jsdom ไม่มี matchMedia (useIsDesktop, next-themes) เทสต์บางไฟล์รันบน node จึงตรวจ window ก่อน
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
