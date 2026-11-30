import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { VIDEO_LOAD_TIMEOUT_MS, VideoPlayer } from "../video-player";

const GOOD = "https://example.com/stream/cam-1.m3u8";

function video(): HTMLVideoElement {
  return screen.getByLabelText("วิดีโอจากกล้อง ทดสอบ") as HTMLVideoElement;
}
function state(): string | null {
  return screen.getByTestId("video-player").getAttribute("data-state");
}
function player(props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
  return <VideoPlayer src={GOOD} label="วิดีโอจากกล้อง ทดสอบ" {...props} />;
}
async function hlsReady() {
  await vi.waitFor(() => expect(globalThis.__hlsInstances).toHaveLength(1));
  return globalThis.__hlsInstances[0];
}
function codedErrors(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter(
    (c) => typeof c[0] === "object" && c[0] !== null && "code" in (c[0] as object),
  );
}

beforeEach(() => {
  globalThis.__hlsInstances.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  // ถอดคอมโพเนนต์ก่อนคืนค่า stub ของ load()/pause() เพราะ cleanup ของตัวเล่นเรียกทั้งสองอย่าง
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("VideoPlayer: URL และการโหลด", () => {
  it("URL ที่ไม่ผ่าน safeUrl เข้า error ทันทีโดยไม่โหลด hls.js", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const bad of [
      "javascript:alert(1)",
      "http://example.com/a.m3u8",
      "//evil.example/a.m3u8",
      "https://u:p@example.com/a.m3u8",
    ]) {
      const { unmount } = render(player({ src: bad }));
      expect(state()).toBe("error");
      expect(screen.getByRole("alert")).toHaveTextContent("กล้องนี้ไม่พร้อม");
      unmount();
    }
    expect(globalThis.__hlsInstances).toHaveLength(0);
    expect(codedErrors(spy)[0]).toEqual([{ code: "E-UI-CAMERA-01", component: "VideoPlayer" }]);
  });

  it("URL ถูกต้อง: เริ่มที่ loading, hls.js โหลดแหล่งเดิม และ loadeddata เข้า playing", async () => {
    render(player());
    expect(state()).toBe("loading");
    expect(screen.getByRole("status")).toHaveTextContent("กำลังโหลดวิดีโอ");
    const hls = await hlsReady();
    expect(hls.loaded).toEqual([GOOD]);
    fireEvent(video(), new Event("loadeddata"));
    expect(state()).toBe("playing");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("เบราว์เซอร์เล่น HLS ได้เอง (Safari): ตั้ง src ตรงและไม่โหลด hls.js", () => {
    vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("maybe");
    render(player());
    expect(video().getAttribute("src")).toBe(GOOD);
    expect(globalThis.__hlsInstances).toHaveLength(0);
  });

  // กรณี import("hls.js") ล้มเหลวอยู่ใน video-player.import-fail.test.tsx (ต้องแทนที่ mock ของโมดูลทั้งไฟล์)

  it("hls.js ไม่รองรับ (isSupported เป็นเท็จ): เข้า error และไม่สร้างตัวเล่น", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Hls = (await import("hls.js")).default;
    vi.spyOn(Hls, "isSupported").mockReturnValue(false);
    render(player());
    await vi.waitFor(() => expect(state()).toBe("error"));
    expect(globalThis.__hlsInstances).toHaveLength(0);
  });
});

describe("VideoPlayer: ข้อผิดพลาดและเวลา", () => {
  it("error ร้ายแรงของ hls.js เข้า error แต่ error ไม่ร้ายแรงไม่กระทบ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(player());
    const hls = await hlsReady();
    act(() => hls.handlers["hlsError"].forEach((fn) => fn("hlsError", { fatal: false })));
    expect(state()).toBe("loading");
    act(() => hls.handlers["hlsError"].forEach((fn) => fn("hlsError", { fatal: true })));
    expect(state()).toBe("error");
  });

  it("event error ของ <video> (เช่น สตรีมหลุดขณะเล่น) เข้า error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(player());
    await hlsReady();
    fireEvent(video(), new Event("loadeddata"));
    expect(state()).toBe("playing");
    fireEvent.error(video());
    expect(state()).toBe("error");
  });

  it("ไม่มีภาพแรกภายใน 10 วินาที เข้า error (fake timers) แต่ก่อนครบเวลายังโหลดอยู่", async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(player());
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(VIDEO_LOAD_TIMEOUT_MS - 1);
    });
    expect(state()).toBe("loading");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(state()).toBe("error");
    expect(codedErrors(spy)).toEqual([[{ code: "E-UI-CAMERA-01", component: "VideoPlayer" }]]);
  });

  it("loadeddata ล้างตัวจับเวลา: ผ่าน 10 วินาทีแล้วยังเล่นอยู่", async () => {
    vi.useFakeTimers();
    render(player());
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent(video(), new Event("loadeddata"));
    act(() => {
      vi.advanceTimersByTime(VIDEO_LOAD_TIMEOUT_MS * 2);
    });
    expect(state()).toBe("playing");
  });
});

describe("VideoPlayer: วงจรชีวิตและการควบคุม", () => {
  it("unmount เรียก destroy() ของตัวเล่น HLS", async () => {
    const { unmount } = render(player());
    const hls = await hlsReady();
    expect(hls.destroyed).toBe(false);
    unmount();
    expect(hls.destroyed).toBe(true);
    // หยุดการดึงข้อมูล: ถอด src แล้วเรียก load()
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
  });

  it("unmount ก่อน import เสร็จ: ไม่สร้างตัวเล่น (cancelled)", async () => {
    const { unmount } = render(player());
    unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(globalThis.__hlsInstances).toHaveLength(0);
  });

  it("[ลองใหม่] กลับ loading สร้างตัวเล่นใหม่ และเรียก onRetry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onRetry = vi.fn();
    render(player({ onRetry }));
    const first = await hlsReady();
    act(() => first.handlers["hlsError"].forEach((fn) => fn("hlsError", { fatal: true })));
    expect(state()).toBe("error");
    expect(first.destroyed).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(state()).toBe("loading");
    await vi.waitFor(() => expect(globalThis.__hlsInstances).toHaveLength(2));
  });

  it("offline เข้า error โดยไม่โหลดสตรีม", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(player({ offline: true }));
    expect(state()).toBe("error");
    expect(globalThis.__hlsInstances).toHaveLength(0);
  });

  it("paused สั่ง pause() และเล่นต่อด้วย play() เมื่อเลิกหยุด", async () => {
    const { rerender } = render(player({ paused: true }));
    await hlsReady();
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    rerender(player({ paused: false }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("กรอบ AI แสดงเฉพาะเมื่อเล่นอยู่และเปิดกรอบ", async () => {
    const boxes = [{ id: "b1", x: 10, y: 20, w: 30, h: 40 }];
    const { rerender } = render(player({ aiBoxes: boxes, showBoxes: true }));
    await hlsReady();
    expect(screen.queryAllByTestId("ai-box")).toHaveLength(0);
    fireEvent(video(), new Event("loadeddata"));
    const box = screen.getByTestId("ai-box");
    expect(box.style.left).toBe("10%");
    expect(box.style.height).toBe("40%");
    rerender(player({ aiBoxes: boxes, showBoxes: false }));
    expect(screen.queryAllByTestId("ai-box")).toHaveLength(0);
  });

  it("ผ่าน axe ทั้งสถานะ loading และ error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = render(player());
    expect(await seriousViolations(a.container)).toEqual([]);
    a.unmount();
    const b = render(player({ src: "javascript:x" }));
    expect(await seriousViolations(b.container)).toEqual([]);
  });
});
