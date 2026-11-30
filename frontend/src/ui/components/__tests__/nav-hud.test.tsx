import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { NavHud, formatDistance } from "../nav-hud";

const AS_OF = "2026-01-01T03:00:00Z";
const hud = { next_turn: "เลี้ยวซ้าย", distance_m: 250, eta_min: 9.5 };

function liveRegions(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll("[aria-live], [role='status'], [role='alert'], [role='log']"),
  );
}

describe("NavHud", () => {
  it("แสดงคำสั่งเลี้ยว ระยะ เวลาถึง และป้ายสถานะข้อมูลของ owner หนึ่งป้าย", () => {
    render(<NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} />);
    expect(screen.getByRole("region", { name: "การนำทาง" })).toBeInTheDocument();
    expect(screen.getByTestId("nav-next-turn")).toHaveTextContent("เลี้ยวซ้าย");
    expect(screen.getByTestId("nav-metrics")).toHaveTextContent("อีก 250 ม. · ถึงใน 10 นาที");
    const owner = document.querySelectorAll('[data-badge-scope="owner"]');
    expect(owner).toHaveLength(1);
    expect(owner[0]).toHaveAttribute("data-status", "SIMULATED");
  });

  it("ข้อความคำสั่งใช้ขนาด --text-hud (28px)", () => {
    render(<NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} />);
    expect(screen.getByTestId("nav-next-turn").className).toContain("text-(length:--text-hud)");
  });

  it("ปุ่มจบการนำทางสูงอย่างน้อย --size-touch-drive (56px) และเรียก onEnd", () => {
    const onEnd = vi.fn();
    render(<NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} onEnd={onEnd} />);
    const btn = screen.getByRole("button", { name: "จบการนำทาง" });
    expect(btn.className).toContain("min-h-(--size-touch-drive)");
    expect(btn.className).toContain("min-w-(--size-touch-drive)");
    fireEvent.click(btn);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("ไม่ส่ง onEnd: ไม่มีปุ่ม", () => {
    render(<NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("มี aria-live เฉพาะข้อความ next_turn (assertive) ไม่มี live region อื่น", () => {
    const { container } = render(
      <NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} onEnd={() => {}} />,
    );
    const regions = liveRegions(container);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toBe(screen.getByTestId("nav-next-turn"));
    expect(regions[0]).toHaveAttribute("aria-live", "assertive");
  });

  it("ประกาศเมื่อ next_turn เปลี่ยนเท่านั้น: เปลี่ยน distance_m อย่างเดียว live region ไม่เปลี่ยน", () => {
    const { rerender, container } = render(
      <NavHud hud={hud} statusLabel="SIMULATED" asOf={AS_OF} />,
    );
    const live = () => liveRegions(container)[0];
    const before = live();
    expect(before.textContent).toBe("เลี้ยวซ้าย");
    rerender(
      <NavHud hud={{ ...hud, distance_m: 120, eta_min: 8 }} statusLabel="SIMULATED" asOf={AS_OF} />,
    );
    expect(live()).toBe(before);
    expect(live().textContent).toBe("เลี้ยวซ้าย");
    expect(screen.getByTestId("nav-metrics")).toHaveTextContent("อีก 120 ม.");
    rerender(
      <NavHud hud={{ ...hud, next_turn: "เลี้ยวขวา" }} statusLabel="SIMULATED" asOf={AS_OF} />,
    );
    expect(live().textContent).toBe("เลี้ยวขวา");
  });

  it("props แบบปิด: ไม่เรนเดอร์ฟิลด์ที่ไม่รู้จัก (เช่น พิกัดที่แอบส่งมา) ลง DOM", () => {
    const sneaky = {
      hud,
      statusLabel: "SIMULATED",
      asOf: AS_OF,
      lat: 13.7,
      lng: 100.5,
    } as unknown as Parameters<typeof NavHud>[0];
    const { container } = render(<NavHud {...sneaky} />);
    expect(container.innerHTML).not.toMatch(/13\.7|100\.5/);
  });

  it("ระยะเกิน 1 กม. แสดงเป็นกม. หนึ่งตำแหน่งทศนิยม", () => {
    expect(formatDistance(999.4)).toBe("999 ม.");
    expect(formatDistance(1250)).toBe("1.3 กม.");
  });

  it("status_label นอกสัญญา: แสดง ไม่ทราบสถานะข้อมูล ไม่โยน error", () => {
    render(<NavHud hud={hud} statusLabel={"BOGUS" as never} asOf="not-a-date" />);
    expect(screen.getByText("ไม่ทราบสถานะข้อมูล")).toBeInTheDocument();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <NavHud hud={hud} statusLabel="LIVE" asOf={AS_OF} onEnd={() => {}} />,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
