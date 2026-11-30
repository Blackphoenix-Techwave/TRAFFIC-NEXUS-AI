import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import {
  DepartureChart,
  ForecastSteps,
  SpreadForecast,
  type DepartureChartBar,
  type SpreadRow,
} from "../forecast";

const AS_OF = "2026-01-01T03:42:00Z";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mockReducedMotion(reduced: boolean) {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({
    matches: reduced && q.includes("prefers-reduced-motion"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

function Steps({ initial = 0, onValue }: { initial?: number; onValue?: (n: number) => void }) {
  const [v, setV] = useState(initial);
  const [playing, setPlaying] = useState(false);
  return (
    <ForecastSteps
      value={v}
      onChange={(n) => {
        onValue?.(n);
        setV(n);
      }}
      playing={playing}
      onPlayingChange={setPlaying}
      summary="อีก 10 นาที กระทบแล้ว 10 จาก 10 ช่วงถนน"
      statusLabel="SIMULATED"
      asOf={AS_OF}
    />
  );
}

describe("ForecastSteps", () => {
  it("แสดงขั้นตอนนี้ +5 +10 +15 +30 และ aria-pressed ตามขั้นปัจจุบัน", () => {
    render(<Steps initial={10} />);
    for (const name of ["ตอนนี้", "+5", "+10", "+15", "+30"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "+10" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "+5" })).toHaveAttribute("aria-pressed", "false");
  });

  it("กดขั้นแล้วเรียก onChange และมีป้าย owner หนึ่งป้าย", () => {
    const onValue = vi.fn();
    const { container } = render(<Steps onValue={onValue} />);
    fireEvent.click(screen.getByRole("button", { name: "+15" }));
    expect(onValue).toHaveBeenCalledWith(15);
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
  });

  it("เล่นเดินหน้าทีละขั้นและหยุดที่ขั้นสุดท้าย", () => {
    vi.useFakeTimers();
    const onValue = vi.fn();
    render(<Steps onValue={onValue} />);
    fireEvent.click(screen.getByRole("button", { name: "เล่นการคาดการณ์" }));
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(onValue).toHaveBeenLastCalledWith(5);
    for (let i = 0; i < 3; i++) {
      act(() => {
        vi.advanceTimersByTime(1500);
      });
    }
    expect(onValue).toHaveBeenLastCalledWith(30);
    expect(screen.getByRole("button", { name: "เล่นการคาดการณ์" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("หยุดกลางทางได้", () => {
    vi.useFakeTimers();
    const onValue = vi.fn();
    render(<Steps onValue={onValue} />);
    fireEvent.click(screen.getByRole("button", { name: "เล่นการคาดการณ์" }));
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    fireEvent.click(screen.getByRole("button", { name: "หยุดการคาดการณ์" }));
    onValue.mockClear();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onValue).not.toHaveBeenCalled();
  });

  it("reduced-motion: กดเล่นแล้วข้ามไปขั้นสุดท้ายทันทีและหยุด ไม่ใช้ timer", () => {
    const restore = mockReducedMotion(true);
    vi.useFakeTimers();
    const onValue = vi.fn();
    render(<Steps onValue={onValue} />);
    fireEvent.click(screen.getByRole("button", { name: "เล่นการคาดการณ์" }));
    expect(onValue).toHaveBeenCalledWith(30);
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.getByRole("button", { name: "เล่นการคาดการณ์" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    restore();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <Steps />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

const rows: SpreadRow[] = [
  {
    id: "1",
    road: "ถ.สายกลาง ช่วงกลาง",
    level: "jam",
    offsetMin: 0,
    statusLabel: "SIMULATED",
    asOf: AS_OF,
  },
  {
    id: "2",
    road: "ถ.ตลาด ช่วงเหนือ",
    level: "jam",
    offsetMin: 5,
    statusLabel: "SIMULATED",
    asOf: AS_OF,
  },
  { id: "3", road: "ถ.สายเหนือ", level: "heavy", offsetMin: 10 },
];

describe("SpreadForecast", () => {
  it("นับถนนที่กระทบแล้ว ณ ขั้นที่เลือกและใช้หัวข้อตามจำนวน", () => {
    render(<SpreadForecast rows={rows} step={5} statusLabel="SIMULATED" asOf={AS_OF} />);
    expect(screen.getByRole("heading", { name: "ถนนที่จะได้รับผลกระทบ (3)" })).toBeInTheDocument();
    expect(screen.getByTestId("spread-summary")).toHaveTextContent(
      "อีก 5 นาที กระทบแล้ว 2 จาก 3 ช่วงถนน",
    );
    expect(screen.getByText("ยังไม่กระทบ")).toBeInTheDocument();
  });

  it("labelScope=set: ป้าย owner หนึ่งป้าย ไม่มีป้ายรายแถว", () => {
    const { container } = render(
      <SpreadForecast rows={rows} step={10} statusLabel="SIMULATED" asOf={AS_OF} />,
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(container.querySelectorAll("[data-badge-scope='row']")).toHaveLength(0);
  });

  it("labelScope=row: ป้าย owner หนึ่งป้ายและป้ายรายแถวทุกแถว แถวไม่มีค่าเป็น unknown", () => {
    const { container } = render(
      <SpreadForecast
        rows={rows}
        step={10}
        labelScope="row"
        statusLabel="SIMULATED"
        asOf={AS_OF}
      />,
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    const rowBadges = container.querySelectorAll("[data-badge-scope='row']");
    expect(rowBadges).toHaveLength(3);
    expect(rowBadges[2]).toHaveAttribute("data-state", "unknown");
  });
});

const bars: DepartureChartBar[] = [
  { time: "17:45", min: 30, max: 36, level: "heavy" },
  { time: "18:00", min: 32, max: 38, level: "heavy" },
  { time: "19:30", min: 27, max: 33, level: "free", fastest: true },
];

describe("DepartureChart", () => {
  function Chart() {
    const [sel, setSel] = useState("18:00");
    return (
      <DepartureChart
        bars={bars}
        selected={sel}
        onSelect={setSel}
        statusLabel="SIMULATED"
        asOf={AS_OF}
      />
    );
  }

  it("แท่งเป็นปุ่ม ชื่อมีเวลา ETA ระดับ และเร็วที่สุด", () => {
    render(<Chart />);
    expect(
      screen.getByRole("button", { name: "ออก 17:45 ใช้เวลา 30–36 นาที หนาแน่น" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ออก 19:30 ใช้เวลา 27–33 นาที ลื่นไหล เร็วที่สุด" }),
    ).toBeInTheDocument();
  });

  it("เลือกแท่งแล้วผลอยู่ใน aria-live และ aria-pressed เปลี่ยน", () => {
    render(<Chart />);
    const live = screen.getByTestId("departure-result");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("ออก 18:00");
    expect(live).toHaveTextContent("32–38 นาที");
    fireEvent.click(screen.getByRole("button", { name: /ออก 19:30/ }));
    expect(live).toHaveTextContent("27–33 นาที");
    expect(live).toHaveTextContent("● ลื่นไหล");
    expect(screen.getByRole("button", { name: /ออก 19:30/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /ออก 18:00/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("มีป้าย owner หนึ่งป้ายและผ่าน axe", async () => {
    const { container } = render(
      <main>
        <Chart />
      </main>,
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
