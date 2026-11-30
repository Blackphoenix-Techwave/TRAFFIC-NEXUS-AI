import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LOCATION_TIMEOUT_MS, requestLocation, type LocationResult } from "../location";
import { useMyLocation } from "../useMyLocation";
import {
  captureConsole,
  failWith,
  FIXTURE_COORDS,
  fakeGeolocation,
  installGeolocation,
  removeGeolocation,
} from "./fixtures";

const POINT = { lat: FIXTURE_COORDS.latitude, lng: FIXTURE_COORDS.longitude };

afterEach(() => {
  removeGeolocation();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("requestLocation", () => {
  it("สำเร็จ: คืนจุด เรียกครั้งเดียวด้วยตัวเลือกที่กำหนด", async () => {
    const geo = fakeGeolocation();
    await expect(requestLocation(geo)).resolves.toEqual({ ok: true, point: POINT });
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(geo.getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      timeout: LOCATION_TIMEOUT_MS,
      maximumAge: 0,
    });
    expect(LOCATION_TIMEOUT_MS).toBe(10_000);
  });

  it.each([
    [1, "denied"],
    [2, "unavailable"],
    [3, "timeout"],
    [99, "unavailable"],
  ])("รหัส %s เป็น %s", async (code, reason) => {
    await expect(requestLocation(fakeGeolocation(failWith(code)))).resolves.toEqual({
      ok: false,
      reason,
    });
  });

  it("เบราว์เซอร์ไม่มี geolocation เป็น unsupported", async () => {
    installGeolocation(undefined);
    await expect(requestLocation()).resolves.toEqual({ ok: false, reason: "unsupported" });
  });

  it("getCurrentPosition โยน error เป็น unavailable ไม่ reject", async () => {
    const geo = fakeGeolocation(() => {
      throw new Error("boom");
    });
    await expect(requestLocation(geo)).resolves.toEqual({ ok: false, reason: "unavailable" });
  });

  it("ไม่ส่งตัวเลือก ใช้ navigator.geolocation ณ ตอนเรียก", async () => {
    const geo = fakeGeolocation();
    installGeolocation(geo);
    await requestLocation();
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
  });
});

describe("useMyLocation", () => {
  it("ไม่เรียกตำแหน่งก่อนผู้ใช้สั่ง", () => {
    const request = vi.fn();
    const { result, rerender } = renderHook(() => useMyLocation(request));
    rerender();
    expect(request).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ me: undefined, status: null });
  });

  it("locating แล้วสำเร็จ: ได้ตำแหน่ง สถานะว่าง ไม่เขียน storage และไม่ log", async () => {
    const calls = captureConsole();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const cookie = document.cookie;
    let resolve!: (r: LocationResult) => void;
    const request = vi.fn(() => new Promise<LocationResult>((r) => (resolve = r)));
    const { result } = renderHook(() => useMyLocation(request));

    let returned: Promise<unknown>;
    act(() => {
      returned = result.current.locate();
    });
    expect(result.current.status).toBe("locating");
    await act(async () => resolve({ ok: true, point: POINT }));

    await expect(returned!).resolves.toEqual(POINT);
    expect(result.current).toMatchObject({ me: POINT, status: null });
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(document.cookie).toBe(cookie);
    expect(calls()).toEqual([]);
  });

  it.each(["denied", "unavailable", "timeout", "unsupported"] as const)(
    "%s: คืน null ตั้งสถานะ log เฉพาะรหัส ไม่เขียน storage",
    async (reason) => {
      const calls = captureConsole();
      const setItem = vi.spyOn(Storage.prototype, "setItem");
      const { result } = renderHook(() => useMyLocation(async () => ({ ok: false, reason })));
      let returned: unknown;
      await act(async () => {
        returned = await result.current.locate();
      });
      expect(returned).toBeNull();
      expect(result.current).toMatchObject({ me: undefined, status: reason });
      expect(setItem).not.toHaveBeenCalled();
      expect(calls()).toEqual([
        [{ event: "location.error", code: `E-UI-LOC-${reason.toUpperCase()}` }],
      ]);
    },
  );

  it.each([
    ["denied", undefined],
    ["unavailable", POINT],
    ["timeout", POINT],
  ] as const)("สำเร็จแล้วต่อด้วย %s: ตำแหน่งเก่า = %o", async (reason, expected) => {
    captureConsole();
    const request = vi
      .fn<() => Promise<LocationResult>>()
      .mockResolvedValueOnce({ ok: true, point: POINT })
      .mockResolvedValueOnce({ ok: false, reason });
    const { result } = renderHook(() => useMyLocation(request));
    await act(async () => void (await result.current.locate()));
    await act(async () => void (await result.current.locate()));
    expect(result.current.me).toEqual(expected);
    expect(result.current.status).toBe(reason);
  });

  it("กดซ้ำ: ผลของครั้งเก่าที่มาช้ากว่าถูกทิ้ง", async () => {
    const calls = captureConsole();
    const resolvers: Array<(r: LocationResult) => void> = [];
    const request = () => new Promise<LocationResult>((r) => resolvers.push(r));
    const { result } = renderHook(() => useMyLocation(request));
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      first = result.current.locate();
      second = result.current.locate();
    });
    await act(async () => resolvers[1]({ ok: true, point: POINT }));
    await act(async () => resolvers[0]({ ok: false, reason: "denied" }));
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toEqual(POINT);
    expect(result.current).toMatchObject({ me: POINT, status: null });
    expect(calls()).toEqual([]);
  });
});
