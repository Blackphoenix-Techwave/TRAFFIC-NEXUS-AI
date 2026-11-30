import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePrefersReducedMotion } from "../use-prefers-reduced-motion";

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.delete(fn),
  }));
  return listeners;
}

afterEach(() => vi.unstubAllGlobals());

describe("usePrefersReducedMotion", () => {
  it("คืน false เมื่อไม่ได้ตั้งลดการเคลื่อนไหว", () => {
    stubMatchMedia(false);
    expect(renderHook(() => usePrefersReducedMotion()).result.current).toBe(false);
  });

  it("คืน true เมื่อผู้ใช้ตั้งลดการเคลื่อนไหว", () => {
    stubMatchMedia(true);
    expect(renderHook(() => usePrefersReducedMotion()).result.current).toBe(true);
  });

  it("ตามการเปลี่ยนค่าและเลิกฟังเมื่อถอดคอมโพเนนต์", () => {
    const listeners = stubMatchMedia(false);
    const { result, unmount } = renderHook(() => usePrefersReducedMotion());
    act(() => listeners.forEach((fn) => fn({ matches: true } as MediaQueryListEvent)));
    expect(result.current).toBe(true);
    unmount();
    expect(listeners.size).toBe(0);
  });
});
