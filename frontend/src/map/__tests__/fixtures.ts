// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์เท่านั้น ห้าม import จากโค้ดจริง
import { vi } from "vitest";

export const FIXTURE_COORDS = { latitude: 13.123456, longitude: 100.654321 };

type Success = (position: { coords: typeof FIXTURE_COORDS }) => void;
type Failure = (error: { code: number; message: string }) => void;
type Call = (success: Success, failure: Failure, options?: PositionOptions) => void;

export const succeed: Call = (success) => success({ coords: FIXTURE_COORDS });
export const failWith =
  (code: number): Call =>
  (_success, failure) =>
    failure({ code, message: "__TN_FIXTURE__ geolocation error" });

export function fakeGeolocation(behaviour: Call = succeed) {
  return { getCurrentPosition: vi.fn(behaviour) };
}

export function installGeolocation(value: unknown) {
  Object.defineProperty(navigator, "geolocation", { configurable: true, value });
}

export function removeGeolocation() {
  delete (navigator as unknown as Record<string, unknown>).geolocation;
}

const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

/** ดักทุกช่องทางของ console แล้วคืนฟังก์ชันอ่านข้อความทั้งหมดที่ถูกพิมพ์ */
export function captureConsole() {
  const spies = CONSOLE.map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  return () => spies.flatMap((spy) => spy.mock.calls);
}
