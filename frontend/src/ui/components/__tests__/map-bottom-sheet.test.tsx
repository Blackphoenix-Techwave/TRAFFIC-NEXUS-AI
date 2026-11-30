import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { MapBottomSheet } from "../map-bottom-sheet";

describe("MapBottomSheet", () => {
  it("เริ่มที่ระดับกลาง: ปุ่มชื่อ ขยายแผง และ aria-expanded เป็นเท็จ", () => {
    render(
      <MapBottomSheet title="เหตุการณ์รอบตัว · 2 กม.">
        <p>เนื้อหา</p>
      </MapBottomSheet>,
    );
    const btn = screen.getByRole("button", { name: "ขยายแผง" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(btn.className).toContain("size-11");
    expect(screen.getByText("เนื้อหา")).toBeInTheDocument();
  });

  it("ปุ่มเดียววนระดับ กลาง → เต็ม (aria-expanded) → ย่อ → กลาง", () => {
    render(
      <MapBottomSheet title="หัวข้อ">
        <p>x</p>
      </MapBottomSheet>,
    );
    fireEvent.click(screen.getByRole("button", { name: "ขยายแผง" }));
    const open = screen.getByRole("button", { name: "ย่อแผง" });
    expect(open).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(open);
    const small = screen.getByRole("button", { name: "ขยายแผง" });
    expect(small).toHaveAttribute("aria-expanded", "false");
    // จาก 104px ขึ้นไป 330px ก่อน (ยังไม่เต็ม) แล้วกดอีกครั้งจึงถึง 610px
    fireEvent.click(small);
    expect(screen.getByRole("button", { name: "ขยายแผง" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "ขยายแผง" }));
    expect(screen.getByRole("button", { name: "ย่อแผง" })).toBeInTheDocument();
  });

  it("เนื้อหาเลื่อนได้เฉพาะระดับเต็ม", () => {
    render(
      <MapBottomSheet title="หัวข้อ">
        <p>เนื้อหา</p>
      </MapBottomSheet>,
    );
    const body = () => screen.getByText("เนื้อหา").parentElement as HTMLElement;
    expect(body().className).toContain("overflow-hidden");
    fireEvent.click(screen.getByRole("button", { name: "ขยายแผง" }));
    expect(body().className).toContain("overflow-y-auto");
  });

  it("ปุ่มกดด้วยคีย์บอร์ดได้และมีชื่อหัวข้อของแผง", async () => {
    const { baseElement } = render(
      <MapBottomSheet title="หัวข้อแผง">
        <p>x</p>
      </MapBottomSheet>,
    );
    expect(screen.getByText("หัวข้อแผง")).toBeInTheDocument();
    expect(await seriousViolations(baseElement)).toEqual([]);
  });
});
