import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VIDEO_LOAD_TIMEOUT_MS, VideoPlayer } from "../video-player";

// ทั้งไฟล์นี้แทนที่ mock ของ hls.js ให้ import ล้มเหลว (chunk โหลดไม่ได้ หรือ CSP บล็อก)
vi.mock("hls.js", () => {
  throw new Error("chunk load failed");
});

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("VideoPlayer: import hls.js ล้มเหลว", () => {
  it("เข้า error ทันทีและ log เฉพาะรหัส ไม่รอตัวจับเวลา 10 วินาที", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<VideoPlayer src="https://example.com/a.m3u8" label="วิดีโอจากกล้อง ทดสอบ" />);
    await vi.waitFor(() =>
      expect(screen.getByTestId("video-player")).toHaveAttribute("data-state", "error"),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("กล้องนี้ไม่พร้อม");
    const coded = spy.mock.calls.filter(
      (c) => typeof c[0] === "object" && c[0] !== null && "code" in (c[0] as object),
    );
    expect(coded).toEqual([[{ code: "E-UI-CAMERA-01", component: "VideoPlayer" }]]);
  });

  it("ตัวจับเวลาถูกล้างหลังล้ม: ผ่าน 10 วินาทีแล้วไม่ log ซ้ำ", async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<VideoPlayer src="https://example.com/a.m3u8" label="วิดีโอจากกล้อง ทดสอบ" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(VIDEO_LOAD_TIMEOUT_MS * 2);
    });
    const coded = spy.mock.calls.filter(
      (c) => typeof c[0] === "object" && c[0] !== null && "code" in (c[0] as object),
    );
    expect(coded).toHaveLength(1);
  });
});
