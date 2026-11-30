import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchScreen } from "../search-screen";

const SILOM = { id: "p1", name: "สีลม", kind: "road", lonlat: [100.53, 13.72] };

afterEach(() => vi.unstubAllGlobals());

describe("SearchScreen ตาม D2-Search", () => {
  it("มีโครงตาม accessibility tree ของ spec", () => {
    render(<SearchScreen onSelect={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "ค้นหาปลายทาง" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "ค้นหาสถานที่" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "เลือกจุดบนแผนที่" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "กลับ" })).toHaveAttribute("href", "/route");
  });

  it("แตะผลลัพธ์ส่งสถานที่ให้ผู้เรียก (ไป /route)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ places: [SILOM] })),
    );
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<SearchScreen onSelect={onSelect} />);
    await user.type(screen.getByRole("searchbox", { name: "ค้นหาสถานที่" }), "สีลม");
    await user.click(await screen.findByRole("button", { name: /สีลม/ }));
    expect(onSelect).toHaveBeenCalledWith(SILOM);
  });

  it("ค้นหาไม่พบ แสดงข้อความ ไม่แต่งผลเอง", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ places: [] })),
    );
    const user = userEvent.setup();
    render(<SearchScreen onSelect={() => {}} />);
    await user.type(screen.getByRole("searchbox", { name: "ค้นหาสถานที่" }), "ไม่มีจริง");
    expect(await screen.findByText("ไม่พบสถานที่ที่ค้นหา")).toBeInTheDocument();
  });

  it("ค้นหาล้มเหลว แสดง error ภาษาไทย", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("x")));
    const user = userEvent.setup();
    render(<SearchScreen onSelect={() => {}} />);
    await user.type(screen.getByRole("searchbox", { name: "ค้นหาสถานที่" }), "สีลม");
    expect(await screen.findByRole("alert")).toHaveTextContent("ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง");
  });
});
