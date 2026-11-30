import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { VideoControls, VideoSeek } from "../video-controls";

describe("VideoControls", () => {
  const base = {
    paused: false,
    onPausedChange: () => {},
    showBoxes: true,
    onShowBoxesChange: () => {},
  };

  it("ชื่อปุ่มหยุด/เล่นสลับตามสถานะ และกดแล้วส่งค่าตรงข้าม", () => {
    const onPausedChange = vi.fn();
    const { rerender } = render(<VideoControls {...base} onPausedChange={onPausedChange} />);
    fireEvent.click(screen.getByRole("button", { name: "หยุดวิดีโอชั่วคราว" }));
    expect(onPausedChange).toHaveBeenLastCalledWith(true);
    rerender(<VideoControls {...base} paused onPausedChange={onPausedChange} />);
    fireEvent.click(screen.getByRole("button", { name: "เล่นวิดีโอ" }));
    expect(onPausedChange).toHaveBeenLastCalledWith(false);
  });

  it("ปุ่มกรอบ AI ใช้ aria-pressed และสลับค่า", () => {
    const onShowBoxesChange = vi.fn();
    render(<VideoControls {...base} onShowBoxesChange={onShowBoxesChange} />);
    const btn = screen.getByRole("button", { name: "กรอบ AI" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btn);
    expect(onShowBoxesChange).toHaveBeenCalledWith(false);
  });

  it("ปุ่มเต็มจอแสดงเมื่อมี onFullscreen เท่านั้น", () => {
    const onFullscreen = vi.fn();
    const { rerender } = render(<VideoControls {...base} />);
    expect(screen.queryByRole("button", { name: "ขยายวิดีโอเต็มจอ" })).toBeNull();
    rerender(<VideoControls {...base} onFullscreen={onFullscreen} />);
    fireEvent.click(screen.getByRole("button", { name: "ขยายวิดีโอเต็มจอ" }));
    expect(onFullscreen).toHaveBeenCalledTimes(1);
  });

  it("disabled ปิดทุกปุ่ม", () => {
    render(<VideoControls {...base} onFullscreen={() => {}} disabled />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
  });

  it("ปุ่มสูงอย่างน้อย 44px (h-11) และอยู่ในกลุ่มชื่อ ควบคุมวิดีโอ", async () => {
    const { container } = render(<VideoControls {...base} onFullscreen={() => {}} />);
    expect(screen.getByRole("group", { name: "ควบคุมวิดีโอ" })).toBeInTheDocument();
    for (const b of screen.getAllByRole("button")) expect(b.className).toContain("h-11");
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("VideoSeek", () => {
  it("แสดงปุ่ม −15 −10 −5 และ สด โดยสดกดอยู่เมื่อ value เป็น 0", () => {
    render(<VideoSeek value={0} onChange={() => {}} />);
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["−15 น.", "−10 น.", "−5 น.", "สด"]);
    expect(screen.getByRole("button", { name: "สด" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "−5 น." })).toHaveAttribute("aria-pressed", "false");
  });

  it("กดปุ่มย้อนส่งจำนวนนาทีที่ย้อนกลับ และ สด ส่ง 0", () => {
    const onChange = vi.fn();
    render(<VideoSeek value={5} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "−15 น." }));
    fireEvent.click(screen.getByRole("button", { name: "สด" }));
    expect(onChange.mock.calls).toEqual([[15], [0]]);
    expect(screen.getByRole("button", { name: "−5 น." })).toHaveAttribute("aria-pressed", "true");
  });

  it("disabled ปิดทุกปุ่ม และผ่าน axe", async () => {
    const { container } = render(<VideoSeek value={0} onChange={() => {}} disabled />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    expect(await seriousViolations(container)).toEqual([]);
  });
});
