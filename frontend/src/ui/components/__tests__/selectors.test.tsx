import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import {
  DayChips,
  DayPicker,
  FontSizeControl,
  IncidentPicker,
  LaneCheckboxGrid,
  ModeSegment,
  PlayButton,
  type FontSize,
} from "../selectors";

describe("ModeSegment / IncidentPicker / DayChips", () => {
  it("ModeSegment เลือกค่าเดียว และกดซ้ำที่ค่าเดิมไม่ล้างค่า", () => {
    const onChange = vi.fn();
    render(
      <ModeSegment
        label="โหมด"
        value="live"
        onChange={onChange}
        items={[
          { value: "live", label: "เหตุที่เกิดอยู่" },
          { value: "whatif", label: "ลองสมมติเหตุ" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "เหตุที่เกิดอยู่" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "ลองสมมติเหตุ" }));
    expect(onChange).toHaveBeenCalledWith("whatif");
    expect(screen.getByRole("radiogroup", { name: "โหมด" })).toBeInTheDocument();
  });

  it("IncidentPicker มีชื่อกลุ่ม เลือกเหตุแล้วเรียก onChange", () => {
    const onChange = vi.fn();
    render(
      <IncidentPicker
        incidents={[
          { value: "a", label: "อุบัติเหตุ · ถ.สายกลาง" },
          { value: "b", label: "ก่อสร้าง · ถ.สายตะวันออก" },
        ]}
        value="a"
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "ก่อสร้าง · ถ.สายตะวันออก" }));
    expect(onChange).toHaveBeenCalledWith("b");
    expect(screen.getByRole("radiogroup", { name: "เลือกเหตุการณ์" })).toBeInTheDocument();
  });

  it("DayChips เลือกค่าเดียว", () => {
    const onChange = vi.fn();
    render(
      <DayChips
        label="วันที่ออก"
        value="today"
        onChange={onChange}
        items={[
          { value: "today", label: "วันนี้" },
          { value: "tomorrow", label: "พรุ่งนี้" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "พรุ่งนี้" }));
    expect(onChange).toHaveBeenCalledWith("tomorrow");
  });
});

describe("DayPicker", () => {
  function Harness() {
    const [v, setV] = useState<string[]>(["mon"]);
    return <DayPicker value={v} onChange={setV} />;
  }

  it("ปุ่มแสดงชื่อย่อ แต่ aria-label เป็นชื่อเต็ม และ aria-pressed ตามค่า", () => {
    render(<Harness />);
    const mon = screen.getByRole("button", { name: "วันจันทร์" });
    expect(mon).toHaveTextContent("จ");
    expect(mon).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "วันอังคาร" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("กดเพื่อเพิ่มและกดอีกครั้งเพื่อเอาออก", () => {
    render(<Harness />);
    const tue = screen.getByRole("button", { name: "วันอังคาร" });
    fireEvent.click(tue);
    expect(tue).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tue);
    expect(tue).toHaveAttribute("aria-pressed", "false");
  });
});

describe("PlayButton", () => {
  it("ชื่อและ aria-pressed สลับตามสถานะ และเรียก onToggle", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<PlayButton playing={false} onToggle={onToggle} />);
    const btn = screen.getByRole("button", { name: "เล่นการคาดการณ์" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<PlayButton playing onToggle={onToggle} />);
    expect(screen.getByRole("button", { name: "หยุดการคาดการณ์" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("FontSizeControl", () => {
  function Harness() {
    const [v, setV] = useState<FontSize>("normal");
    return <FontSizeControl value={v} onChange={setV} />;
  }

  it("ตั้ง font-size ที่ <html> ตามตัวเลือก และคืนค่าเดิมเมื่อ unmount", () => {
    document.documentElement.style.fontSize = "";
    const { unmount } = render(<Harness />);
    expect(document.documentElement.style.fontSize).toBe("100%");
    fireEvent.click(screen.getByRole("radio", { name: "ใหญ่มาก" }));
    expect(document.documentElement.style.fontSize).toBe("125%");
    fireEvent.click(screen.getByRole("radio", { name: "ใหญ่" }));
    expect(document.documentElement.style.fontSize).toBe("112.5%");
    unmount();
    expect(document.documentElement.style.fontSize).toBe("");
  });

  it("ไม่เขียน localStorage", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem");
    render(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: "ใหญ่" }));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("LaneCheckboxGrid", () => {
  const lanes = [
    { value: "left", label: "เลนซ้าย" },
    { value: "mid", label: "เลนกลาง" },
    { value: "all", label: "ปิดทุกเลน" },
  ];
  function Harness({ invalid }: { invalid?: boolean }) {
    const [v, setV] = useState<string[]>([]);
    return (
      <LaneCheckboxGrid
        lanes={lanes}
        value={v}
        onChange={setV}
        invalid={invalid}
        describedBy="err"
      />
    );
  }

  it("เป็น fieldset มี legend และติ๊กได้หลายช่อง", () => {
    render(<Harness />);
    expect(screen.getByRole("group", { name: "ช่องจราจรที่ได้รับผลกระทบ" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "เลนซ้าย" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "เลนกลาง" }));
    expect(screen.getByRole("checkbox", { name: "เลนซ้าย" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "เลนกลาง" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "เลนซ้าย" }));
    expect(screen.getByRole("checkbox", { name: "เลนซ้าย" })).not.toBeChecked();
  });

  it("ทั้งแถวเป็น label สูง ≥ 44px และ invalid ตั้ง aria-invalid", () => {
    render(<Harness invalid />);
    const cb = screen.getByRole("checkbox", { name: "เลนซ้าย" });
    expect(cb.closest("label")?.className).toContain("min-h-11");
    expect(cb).toHaveAttribute("aria-invalid", "true");
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <Harness />
        <DayPicker value={[]} onChange={() => {}} />
        <PlayButton playing={false} onToggle={() => {}} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
