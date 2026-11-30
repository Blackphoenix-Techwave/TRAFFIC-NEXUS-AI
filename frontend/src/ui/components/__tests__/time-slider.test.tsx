import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { TimeSlider, type TimeSliderProps } from "../time-slider";

afterEach(() => {
  vi.useRealTimers();
});

function Harness(
  props: Partial<TimeSliderProps> & { initial?: number; spy?: (n: number) => void },
) {
  const [v, setV] = useState(props.initial ?? 0);
  return (
    <TimeSlider
      durationMin={props.durationMin ?? 5}
      value={v}
      onChange={(n) => {
        props.spy?.(n);
        setV(n);
      }}
      startAt={props.startAt}
      disabled={props.disabled}
      speed={props.speed}
    />
  );
}

const thumb = () => screen.getByRole("slider");

describe("TimeSlider", () => {
  it("แสดงนาทีปัจจุบัน ช่วง และ aria-valuetext แบบไม่มี startAt", () => {
    render(<TimeSlider durationMin={30} value={7} onChange={vi.fn()} />);
    expect(screen.getByTestId("time-value")).toHaveTextContent("7");
    expect(thumb()).toHaveAttribute("aria-valuemin", "0");
    expect(thumb()).toHaveAttribute("aria-valuemax", "30");
    expect(thumb()).toHaveAttribute("aria-valuetext", "นาทีที่ 7 จาก 30");
  });

  it("aria-valuetext เป็นเวลานาฬิกาเมื่อมี startAt", () => {
    render(
      <TimeSlider durationMin={30} value={15} startAt="2026-01-01T03:00:00Z" onChange={vi.fn()} />,
    );
    expect(thumb()).toHaveAttribute("aria-valuetext", "10:15 น.");
  });

  it("คีย์บอร์ด: ลูกศร ±1, PageUp/PageDown ±10, Home/End", () => {
    const spy = vi.fn();
    render(<Harness durationMin={30} initial={15} spy={spy} />);
    fireEvent.keyDown(thumb(), { key: "ArrowRight" });
    expect(spy).toHaveBeenLastCalledWith(16);
    fireEvent.keyDown(thumb(), { key: "ArrowLeft" });
    expect(spy).toHaveBeenLastCalledWith(15);
    fireEvent.keyDown(thumb(), { key: "PageUp" });
    expect(spy).toHaveBeenLastCalledWith(25);
    fireEvent.keyDown(thumb(), { key: "PageDown" });
    expect(spy).toHaveBeenLastCalledWith(15);
    fireEvent.keyDown(thumb(), { key: "Home" });
    expect(spy).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(thumb(), { key: "End" });
    expect(spy).toHaveBeenLastCalledWith(30);
  });

  it("ปุ่ม − และ + เปลี่ยนทีละ 1 นาที และปิดที่ขอบช่วง", () => {
    const onChange = vi.fn();
    const { rerender } = render(<TimeSlider durationMin={30} value={0} onChange={onChange} />);
    expect(screen.getByTestId("time-prev")).toBeDisabled();
    fireEvent.click(screen.getByTestId("time-next"));
    expect(onChange).toHaveBeenLastCalledWith(1);
    rerender(<TimeSlider durationMin={30} value={30} onChange={onChange} />);
    expect(screen.getByTestId("time-next")).toBeDisabled();
    fireEvent.click(screen.getByTestId("time-prev"));
    expect(onChange).toHaveBeenLastCalledWith(29);
  });

  it("Space บนตัวเลื่อนเล่นและหยุด; เล่นแล้วเพิ่มทีละนาทีตามความเร็ว", () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    render(<Harness durationMin={5} spy={spy} />);
    expect(screen.getByTestId("time-play")).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(thumb(), { key: " " });
    expect(screen.getByTestId("time-play")).toHaveAttribute("aria-pressed", "true");
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(spy.mock.calls.map((c) => c[0])).toEqual([1, 2]);
    fireEvent.keyDown(thumb(), { key: " " });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("เล่นถึงนาทีสุดท้ายแล้วหยุดเอง ไม่วนซ้ำ", () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    render(<Harness durationMin={3} initial={1} spy={spy} />);
    fireEvent.click(screen.getByTestId("time-play"));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(spy.mock.calls.map((c) => c[0])).toEqual([2, 3]);
    expect(screen.getByTestId("time-play")).toHaveAttribute("aria-pressed", "false");
  });

  it("เปลี่ยนความเร็วเป็น 2× เล่นทุก 500 ms", () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    render(<Harness durationMin={10} spy={spy} />);
    fireEvent.click(screen.getByTestId("time-speed")); // 1 → 2
    expect(screen.getByTestId("time-speed")).toHaveTextContent("2×");
    fireEvent.click(screen.getByTestId("time-play"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("เริ่มจากไม่เล่นเสมอ ไม่เล่นเองแม้ prefers-reduced-motion", () => {
    vi.useFakeTimers();
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: true })) as typeof window.matchMedia;
    const spy = vi.fn();
    render(<Harness durationMin={5} spy={spy} />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(spy).not.toHaveBeenCalled();
    window.matchMedia = mm;
  });

  it("disabled ปิดทั้งชุดและหยุดการเล่นที่กำลังทำงาน", () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    const { rerender } = render(<Harness durationMin={5} spy={spy} />);
    fireEvent.click(screen.getByTestId("time-play"));
    rerender(<Harness durationMin={5} spy={spy} disabled />);
    expect(screen.getByTestId("time-prev")).toBeDisabled();
    expect(screen.getByTestId("time-next")).toBeDisabled();
    expect(screen.getByTestId("time-play")).toBeDisabled();
    expect(thumb()).toHaveAttribute("data-disabled");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("ผ่าน axe ไม่มี serious หรือ critical", async () => {
    const { container } = render(
      <main>
        <TimeSlider durationMin={30} value={3} onChange={vi.fn()} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
