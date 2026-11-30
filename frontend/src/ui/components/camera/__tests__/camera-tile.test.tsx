import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Camera } from "@/api/types";
import { seriousViolations } from "@/test/helpers";
import { CameraTile } from "../camera-tile";
import { MAX_OPEN_CAMERAS } from "../constants";

function cam(over: Partial<Camera> = {}): Camera {
  return {
    as_of: "2026-01-01T03:00:00Z",
    camera_id: "cam-1",
    district: "วัฒนา",
    freshness: "live",
    location: { lat: 13.737, lng: 100.56 },
    name: "แยกอโศก",
    source: null,
    status_label: "SIMULATED",
    stream_url: "https://example.com/stream/cam-1.m3u8",
    ...over,
  };
}

const realMatchMedia = window.matchMedia;

beforeEach(() => {
  globalThis.__hlsInstances.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
});

describe("CameraTile", () => {
  it("เป็น region ชื่อกล้อง มีป้ายสถานะข้อมูลของ owner หนึ่งป้ายและเวลาข้อมูล", () => {
    render(<CameraTile camera={cam()} />);
    expect(screen.getByRole("region", { name: "แยกอโศก" })).toBeInTheDocument();
    const owner = document.querySelectorAll('[data-badge-scope="owner"]');
    expect(owner).toHaveLength(1);
    expect(owner[0]).toHaveAttribute("data-status", "SIMULATED");
    expect(owner[0].getAttribute("aria-label")).toContain("ผลจำลอง เวลา");
    expect(screen.getByLabelText("วิดีโอจากกล้อง แยกอโศก")).toBeInTheDocument();
  });

  it("ป้าย freshness มาจากสัญญา: live/delayed/stale และป้าย LIVE เฉพาะภาพสด", () => {
    const { rerender } = render(<CameraTile camera={cam({ freshness: "live" })} />);
    expect(screen.getByTestId("camera-freshness")).toHaveTextContent("◉ ภาพสด");
    expect(screen.getByTestId("live-badge")).toBeInTheDocument();
    rerender(<CameraTile camera={cam({ freshness: "delayed" })} />);
    expect(screen.getByTestId("camera-freshness")).toHaveTextContent("◐ ภาพล่าช้า");
    expect(screen.queryByTestId("live-badge")).toBeNull();
    rerender(<CameraTile camera={cam({ freshness: "stale" })} />);
    expect(screen.getByTestId("camera-freshness")).toHaveTextContent("○ ภาพเก่า");
  });

  it("stream_url ไม่ผ่าน safeUrl: แสดง กล้องนี้ไม่พร้อม พร้อม [ลองใหม่] และไม่โหลด hls.js", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<CameraTile camera={cam({ stream_url: "javascript:alert(1)" })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("กล้องนี้ไม่พร้อม");
    expect(screen.getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
    expect(globalThis.__hlsInstances).toHaveLength(0);
  });

  it("Enter ที่ตัวกล้องขยาย และ Esc ปิดแล้วคืนโฟกัสที่ตัวกล้อง", () => {
    const onExpandedChange = vi.fn();
    render(<CameraTile camera={cam()} onExpandedChange={onExpandedChange} />);
    const tile = screen.getByRole("region", { name: "แยกอโศก" });
    tile.focus();
    expect(tile).toHaveAttribute("data-expanded", "false");
    fireEvent.keyDown(tile, { key: "Enter" });
    expect(tile).toHaveAttribute("data-expanded", "true");
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);
    screen.getByRole("button", { name: "ย่อกล้อง" }).focus();
    fireEvent.keyDown(screen.getByRole("button", { name: "ย่อกล้อง" }), { key: "Escape" });
    expect(tile).toHaveAttribute("data-expanded", "false");
    expect(onExpandedChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(tile);
  });

  it("Enter ที่ปุ่มข้างใน ไม่ถูกนับเป็นการขยายซ้ำซ้อน และปุ่มขยายมี aria-expanded", () => {
    render(<CameraTile camera={cam()} />);
    const toggle = screen.getByRole("button", { name: "ขยายกล้อง" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(toggle, { key: "Enter" });
    expect(screen.getByRole("region", { name: "แยกอโศก" })).toHaveAttribute(
      "data-expanded",
      "false",
    );
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "ย่อกล้อง" })).toHaveAttribute("aria-expanded", "true");
  });

  it("ปุ่มหยุดมีทั้งตอนย่อและขยาย และกดแล้วเปลี่ยนเป็นเล่น", () => {
    render(<CameraTile camera={cam()} />);
    fireEvent.click(screen.getByRole("button", { name: "หยุดวิดีโอชั่วคราว" }));
    expect(screen.getByRole("button", { name: "เล่นวิดีโอ" })).toBeInTheDocument();
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it("prefers-reduced-motion: เริ่มที่หยุด ไม่เล่นเอง", () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes("reduce"),
      media: q,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    render(<CameraTile camera={cam()} />);
    expect(screen.getByRole("button", { name: "เล่นวิดีโอ" })).toBeInTheDocument();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("ย้อนดูและผล AI แสดงเฉพาะตอนขยาย และ onSeek รับจำนวนนาที", () => {
    const onSeek = vi.fn();
    render(
      <CameraTile
        camera={cam()}
        detections={["รถจอดขวาง 2 คัน"]}
        detectionsTime="14:32"
        onSeek={onSeek}
      />,
    );
    expect(screen.queryByText("ย้อนดู")).toBeNull();
    expect(screen.queryByTestId("ai-detections")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ขยายกล้อง" }));
    fireEvent.click(screen.getByRole("button", { name: "−10 น." }));
    expect(onSeek).toHaveBeenCalledWith(10);
    expect(screen.getByTestId("ai-detections")).toHaveTextContent("รถจอดขวาง 2 คัน");
  });

  it("expanded ที่ควบคุมจากภายนอกมีผลเหนือสถานะภายใน", () => {
    const { rerender } = render(<CameraTile camera={cam()} expanded={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ขยายกล้อง" }));
    expect(screen.getByRole("region", { name: "แยกอโศก" })).toHaveAttribute(
      "data-expanded",
      "false",
    );
    rerender(<CameraTile camera={cam()} expanded />);
    expect(screen.getByRole("region", { name: "แยกอโศก" })).toHaveAttribute(
      "data-expanded",
      "true",
    );
  });

  it("status_label นอกสัญญา: แสดง ไม่ทราบสถานะข้อมูล ไม่โยน error", () => {
    render(<CameraTile camera={cam({ status_label: "BOGUS" as Camera["status_label"] })} />);
    expect(screen.getByText("ไม่ทราบสถานะข้อมูล")).toBeInTheDocument();
  });

  it("unmount ล้างตัวเล่น HLS (destroy)", async () => {
    const { unmount } = render(<CameraTile camera={cam()} />);
    await vi.waitFor(() => expect(globalThis.__hlsInstances).toHaveLength(1));
    const hls = globalThis.__hlsInstances[0];
    act(() => unmount());
    expect(hls.destroyed).toBe(true);
  });

  it("MAX_OPEN_CAMERAS เป็น 4", () => {
    expect(MAX_OPEN_CAMERAS).toBe(4);
  });

  it("ผ่าน axe ทั้งตอนย่อ ขยาย และ error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = render(<CameraTile camera={cam()} expanded detections={["x"]} onSeek={() => {}} />);
    expect(await seriousViolations(a.container)).toEqual([]);
    a.unmount();
    const b = render(<CameraTile camera={cam({ stream_url: "http://bad" })} />);
    expect(await seriousViolations(b.container)).toEqual([]);
  });
});
