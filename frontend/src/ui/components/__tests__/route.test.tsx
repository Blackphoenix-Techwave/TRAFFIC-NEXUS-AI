import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { makeRoute, seriousViolations } from "@/test/helpers";
import {
  CommuteCard,
  DepartureBars,
  DepartureOptions,
  RouteEndpoints,
  RouteImpactCard,
  RouteOptionCard,
  RouteOptionList,
} from "../route";

const AS_OF = "2026-01-01T03:42:00Z";

function Routes({ onConfirm }: { onConfirm?: (id: string) => void }) {
  const [v, setV] = useState("r1");
  return (
    <RouteOptionList label="เส้นทาง · ออกตอนนี้" value={v} onValueChange={setV}>
      <RouteOptionCard
        route={makeRoute({ option_id: "r1", label: "A" })}
        name="ทางด่วน"
        distanceKm={14.2}
        etaMin={26}
        etaMax={31}
        level="free"
        recommended
        note="ค่าผ่านทาง 50 บาท"
        onConfirm={onConfirm}
      />
      <RouteOptionCard
        route={makeRoute({ option_id: "r2", label: "B", kind: "avoid_incident" })}
        name="ถ.สายกลาง"
        distanceKm={11.8}
        etaMin={44}
        etaMax={49}
        level="jam"
        segments={[
          { level: "free", weight: 1 },
          { level: "jam", weight: 2 },
        ]}
        onConfirm={onConfirm}
      />
    </RouteOptionList>
  );
}

describe("RouteOptionCard / RouteOptionList", () => {
  it("เป็น radiogroup มีชื่อ ชื่อ radio มีช่วงเวลา ระดับ และสถานะข้อมูล", () => {
    render(<Routes />);
    expect(screen.getByRole("radiogroup", { name: "เส้นทาง · ออกตอนนี้" })).toBeInTheDocument();
    const a = screen.getByRole("radio", { name: /A · ทางด่วน/ });
    expect(a).toBeChecked();
    expect(a).toHaveAccessibleName(
      /★ แนะนำ ค่าผ่านทาง 50 บาท 14.2 กม. 26–31 นาที \(ช่วงคาดการณ์\) ● ลื่นไหล/,
    );
    expect(a).toHaveAccessibleName(/ผลจำลอง/);
  });

  it("ลูกศรลงย้ายการเลือกไปการ์ดถัดไป", async () => {
    const user = userEvent.setup();
    render(<Routes />);
    await user.click(screen.getByRole("radio", { name: /A · ทางด่วน/ }));
    // jsdom: ลูกศรย้ายโฟกัส (roving) ส่วนการเลือกยืนยันด้วย Space เหมือนเทสต์ ToggleGroup ของ primitives
    await user.keyboard("{ArrowDown}");
    const b = screen.getByRole("radio", { name: /B · ถ.สายกลาง/ });
    expect(b).toHaveFocus();
    await user.keyboard(" ");
    expect(b).toBeChecked();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("radio", { name: /A · ทางด่วน/ })).toHaveFocus();
  });

  it("Enter ยืนยันเส้นทางที่โฟกัส", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Routes onConfirm={onConfirm} />);
    screen.getByRole("radio", { name: /A · ทางด่วน/ }).focus();
    await user.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledWith("r1");
  });

  it("แต่ละการ์ดมีป้ายข้อมูล owner หนึ่งป้าย ไม่ซ้อนกับ EtaRange/TrafficStrip", () => {
    const { container } = render(<Routes />);
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(2);
    expect(
      container.querySelector("[data-testid='route-card-r2'] [data-badge-scope='owner']"),
    ).not.toBeNull();
  });

  it("ป้ายสถานะไม่ถูกต้องของเส้นทางแสดงสถานะไม่ทราบและไม่โยน error", () => {
    const bad = makeRoute({ status_label: "BOGUS" as never, as_of: "not-a-date" });
    render(
      <RouteOptionList label="x" value="r1" onValueChange={() => {}}>
        <RouteOptionCard route={bad} name="n" distanceKm={1} etaMin={1} etaMax={2} level="heavy" />
      </RouteOptionList>,
    );
    expect(screen.getByTestId("status-badge")).toHaveTextContent("ไม่ทราบสถานะข้อมูล");
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <Routes />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("CommuteCard", () => {
  const base = {
    destination: "ที่ทำงาน",
    etaMin: 32,
    etaMax: 38,
    deltaVsUsual: 8,
    via: "ถ.สายเหนือ",
    arriveAt: "18:12",
    mapsUrl: "https://www.google.com/maps/dir/?api=1&destination=1,2&travelmode=driving",
    statusLabel: "SIMULATED" as const,
    asOf: AS_OF,
  };

  it("แสดงชื่อ ช่วงเวลา ส่วนต่างจากปกติ และป้ายข้อมูลหนึ่งป้าย", () => {
    const { container } = render(<CommuteCard {...base} />);
    expect(screen.getByRole("heading", { name: "ไปที่ทำงาน · ออกตอนนี้" })).toBeInTheDocument();
    expect(container).toHaveTextContent("32–38 นาที");
    expect(container).toHaveTextContent("▲ ช้ากว่าปกติ 8 นาที");
    expect(container).toHaveTextContent("ผ่าน ถ.สายเหนือ · ถึงราว 18:12");
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
  });

  it("ลิงก์เริ่มเดินทางเปิดแท็บใหม่แบบ noopener", () => {
    render(<CommuteCard {...base} />);
    const a = screen.getByRole("link", { name: "เริ่มเดินทาง ↗" });
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each([
    "javascript:alert(1)",
    "//evil.test/x",
    "https://user:pass@evil.test/",
    "http://evil.test/",
  ])("mapsUrl ที่ไม่ปลอดภัย %s ไม่เป็นลิงก์", (bad) => {
    render(<CommuteCard {...base} mapsUrl={bad} />);
    expect(screen.queryByRole("link", { name: "เริ่มเดินทาง ↗" })).toBeNull();
    expect(screen.getByText("เริ่มเดินทาง ↗")).toBeInTheDocument();
  });

  it("เร็วกว่าปกติ และเท่าปกติ", () => {
    const { rerender, container } = render(<CommuteCard {...base} deltaVsUsual={-5} />);
    expect(container).toHaveTextContent("● เร็วกว่าปกติ 5 นาที");
    rerender(<CommuteCard {...base} deltaVsUsual={0} />);
    expect(container).toHaveTextContent("● เท่าปกติ");
  });
});

describe("เลือกเวลาออกและจุดเริ่ม", () => {
  function Options() {
    const [v, setV] = useState("now");
    return (
      <DepartureOptions
        options={[
          { value: "now", label: "ออกตอนนี้" },
          { value: "15", label: "อีก 15 นาที" },
        ]}
        value={v}
        onChange={setV}
        customHref="/route?depart=custom"
        hint="AI แนะนำ: ออกตอนนี้ใช้ ทางด่วน"
        bars={{
          title: "เวลาเดินทางถ้าออกช่วงต่าง ๆ",
          items: [
            { id: "0", minutes: 28, label: "ตอนนี้" },
            { id: "15", minutes: 30, label: "+15" },
          ],
        }}
        statusLabel="SIMULATED"
        asOf={AS_OF}
      />
    );
  }

  it("DepartureOptions: เปลี่ยนตัวเลือก มีลิงก์เลือกเวลาเอง และป้าย owner หนึ่งป้าย", () => {
    const { container } = render(<Options />);
    fireEvent.click(screen.getByRole("radio", { name: "อีก 15 นาที" }));
    expect(screen.getByRole("radio", { name: "อีก 15 นาที" })).toBeChecked();
    expect(screen.getByRole("link", { name: "เลือกเวลาเอง" })).toHaveAttribute(
      "href",
      "/route?depart=custom",
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
  });

  it("DepartureBars: แสดงนาทีและหน่วย ไม่มีป้ายของตัวเอง", () => {
    const { container } = render(
      <DepartureBars title="ช่วง" bars={[{ id: "a", minutes: 28, label: "ตอนนี้" }]} />,
    );
    expect(container).toHaveTextContent("28");
    expect(container).toHaveTextContent("หน่วย: นาที");
    expect(container.querySelector("[data-badge-scope]")).toBeNull();
  });

  it("RouteEndpoints: พิมพ์จุดเริ่ม และปลายทางเป็นลิงก์พร้อมชื่อเต็ม", () => {
    const onFromChange = vi.fn();
    render(
      <RouteEndpoints
        from=""
        onFromChange={onFromChange}
        to="ที่ทำงาน"
        toHint="บันทึกไว้"
        toHref="/search"
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "จุดเริ่มต้น" }), {
      target: { value: "บ้าน" },
    });
    expect(onFromChange).toHaveBeenCalledWith("บ้าน");
    expect(
      screen.getByRole("link", { name: "ปลายทาง: ที่ทำงาน (บันทึกไว้) — แตะเพื่อเปลี่ยน" }),
    ).toHaveAttribute("href", "/search");
  });

  it("RouteImpactCard: ข้อความ ลิงก์ และป้าย owner", () => {
    const { container } = render(
      <RouteImpactCard
        title="เส้นทางของคุณ"
        message="จะช้าลงราว 32–37 นาที"
        linkHref="/route"
        linkLabel="เทียบเวลาออกเดินทาง →"
        statusLabel="SIMULATED"
        asOf={AS_OF}
      />,
    );
    expect(screen.getByRole("link", { name: "เทียบเวลาออกเดินทาง →" })).toHaveAttribute(
      "href",
      "/route",
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <Options />
        <RouteEndpoints from="a" onFromChange={() => {}} to="b" toHref="/search" />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
