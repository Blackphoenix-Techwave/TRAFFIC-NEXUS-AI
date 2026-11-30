import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/app";
import { requestTrip, searchPlaces, tripErrorMessage } from "../trip-api";
import { SCREEN_STRINGS } from "../strings";
import { clearTripId, loadTripId, saveTripId } from "../trip-session";

const E = SCREEN_STRINGS.trip.error;

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("requestTrip", () => {
  it("ส่งพิกัดใน body ของ POST /api/trips เท่านั้น ไม่อยู่ใน URL", async () => {
    const fn = mockFetch(200, { jobId: "j1" });
    await requestTrip([100.5, 13.7], [100.6, 13.8]);
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/trips");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ from: [100.5, 13.7], to: [100.6, 13.8] });
  });

  it("ได้ jobId", async () => {
    mockFetch(200, { jobId: "j1" });
    await expect(requestTrip([100.5, 13.7], [100.6, 13.8])).resolves.toEqual({
      kind: "job",
      jobId: "j1",
    });
  });

  it("ได้ trip", async () => {
    mockFetch(200, { trip: { id: "t1" } });
    await expect(requestTrip([100.5, 13.7], [100.6, 13.8])).resolves.toEqual({
      kind: "trip",
      tripId: "t1",
    });
  });

  it.each([
    [400, "OUT_OF_AREA", E.outOfArea],
    [429, "RATE_LIMITED", E.rateLimited],
    [503, "AI_UNAVAILABLE", E.server],
    [500, "INTERNAL", E.server],
    [404, "NO_ROUTE", E.noRoute],
  ])("สถานะ %i รหัส %s แสดงข้อความไทยที่ตรงกัน", async (status, code, message) => {
    mockFetch(status, { error: { code, message: "ข้อความจาก server ที่ไม่ควรแสดงตรงๆ" } });
    const err = await requestTrip([100.5, 13.7], [100.6, 13.8]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(tripErrorMessage(err)).toBe(message);
  });

  it("429 ที่ไม่มี body ยังเป็นถี่เกินไป", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
    const err = await requestTrip([100.5, 13.7], [100.6, 13.8]).catch((e: unknown) => e);
    expect(tripErrorMessage(err)).toBe(E.rateLimited);
  });

  it("เชื่อมต่อไม่ได้เป็นข้อความระบบไม่พร้อม", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await requestTrip([100.5, 13.7], [100.6, 13.8]).catch((e: unknown) => e);
    expect(tripErrorMessage(err)).toBe(E.server);
  });

  it("ตอบสำเร็จแต่รูปแบบผิดเป็นข้อผิดพลาด ไม่แต่งค่าเอง", async () => {
    mockFetch(200, { something: "else" });
    await expect(requestTrip([100.5, 13.7], [100.6, 13.8])).rejects.toBeInstanceOf(ApiError);
  });
});

describe("searchPlaces", () => {
  it("ส่งเฉพาะข้อความค้นหา และกรองผลที่รูปแบบผิดออก", async () => {
    const fn = mockFetch(200, {
      places: [
        { id: "p1", name: "สีลม", kind: "road", lonlat: [100.53, 13.72] },
        { id: "bad", name: "ไม่มีพิกัด", kind: "road" },
      ],
    });
    const places = await searchPlaces("สีลม");
    expect(JSON.parse((fn.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({
      q: "สีลม",
    });
    expect(places.map((p) => p.id)).toEqual(["p1"]);
  });
});

describe("trip-session", () => {
  it("เก็บเฉพาะ tripId ไม่มีพิกัดใน sessionStorage", () => {
    saveTripId("t1");
    expect(loadTripId()).toBe("t1");
    const all = Object.keys(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k)}`);
    expect(all).toEqual(["tn-trip-id=t1"]);
    clearTripId();
    expect(loadTripId()).toBeNull();
  });
});
