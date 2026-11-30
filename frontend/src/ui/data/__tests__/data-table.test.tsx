import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import DataTable, {
  DATA_TABLE_PAGE_SIZE,
  type DataTableColumn,
  type DataTableRow,
} from "../DataTable";
import { DataTableLazy, createDataTableLazy } from "../DataTableLazy";

const AS_OF = "2026-01-01T03:00:00Z";
const columns: DataTableColumn[] = [
  { field: "title", headerName: "เหตุการณ์", flex: 1, minWidth: 160 },
  { field: "road", headerName: "ถนน", flex: 1, minWidth: 120 },
];

function makeRows(n: number, withLabel = false): DataTableRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    title: `เหตุการณ์ที่ ${i + 1}`,
    road: `ถ.สาย ${i + 1}`,
    ...(withLabel ? { status_label: "LIVE", as_of: AS_OF } : {}),
  }));
}

function renderTable(props: Partial<React.ComponentProps<typeof DataTable>> = {}) {
  return render(
    <DataTable rows={makeRows(3)} columns={columns} statusLabel="LIVE" asOf={AS_OF} {...props} />,
  );
}

function bodyRows() {
  return screen.getAllByRole("row").filter((r) => r.getAttribute("data-id") !== null);
}

// jsdom แจ้ง "Could not parse CSS stylesheet" ทุกครั้งที่ Emotion ใส่ @layer (jsdom ยังไม่รู้จัก) ไม่กระทบผลเทสต์
// กรองเฉพาะข้อความนี้ ข้อผิดพลาดอื่นยังพิมพ์ตามเดิม
const realConsoleError = console.error.bind(console);
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes("Could not parse CSS stylesheet")) return;
    realConsoleError(...args);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DataTable: สถานะทั้งสี่", () => {
  it("loading: แสดง skeleton role=status ไม่มีตารางและไม่มีป้ายสถานะข้อมูล", () => {
    renderTable({ loading: true });
    expect(screen.getByRole("status", { name: "กำลังโหลดตาราง" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    expect(document.querySelectorAll("[data-badge-scope]")).toHaveLength(0);
  });

  it("empty: แสดงข้อความ ไอคอน ปุ่มทำต่อ และป้ายสถานะของชุดหนึ่งป้าย", async () => {
    const onClick = vi.fn();
    renderTable({ rows: [], emptyText: "ยังไม่มีเหตุการณ์", emptyAction: { onClick } });
    expect(screen.getByText("ยังไม่มีเหตุการณ์")).toBeInTheDocument();
    expect(document.querySelectorAll('[data-badge-scope="owner"]')).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "ทำต่อ" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("empty: ไม่ส่ง emptyText ใช้ข้อความเริ่มต้นและไม่มีปุ่ม", () => {
    renderTable({ rows: [] });
    expect(screen.getByText("ยังไม่มีข้อมูล")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("error: Alert role=alert พร้อมรหัสและ [ลองใหม่] ที่เรียก onRetry และไม่แสดงตาราง", async () => {
    const onRetry = vi.fn();
    renderTable({ error: { code: "E-UI-TABLE-01" }, onRetry });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("E-UI-TABLE-01");
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "ลองใหม่" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("ready: เรนเดอร์ grid ที่มีชื่อ พร้อมแถวและป้าย owner หนึ่งป้ายตามค่าของชุด", async () => {
    renderTable();
    const grid = await screen.findByRole("grid", { name: "ตารางข้อมูล" });
    expect(grid).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("เหตุการณ์ที่ 1")).toBeInTheDocument());
    const owner = document.querySelectorAll('[data-badge-scope="owner"]');
    expect(owner).toHaveLength(1);
    expect(owner[0]).toHaveAttribute("data-status", "LIVE");
    expect(document.querySelectorAll('[data-badge-scope="row"]')).toHaveLength(0);
  });
});

describe("DataTable: labelScope", () => {
  it('"set" (ค่าเริ่มต้น): ไม่มีคอลัมน์สถานะข้อมูลรายแถวแม้แถวมี status_label', async () => {
    renderTable({ rows: makeRows(3, true) });
    await screen.findByRole("grid");
    expect(screen.queryByRole("columnheader", { name: "สถานะข้อมูล" })).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-badge-scope="row"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-badge-scope="owner"]')).toHaveLength(1);
  });

  it('"row": ป้าย owner หนึ่งป้ายและป้าย row หนึ่งป้ายต่อแถวที่เรนเดอร์', async () => {
    renderTable({ rows: makeRows(3, true), labelScope: "row" });
    await screen.findByRole("columnheader", { name: "สถานะข้อมูล" });
    await waitFor(() =>
      expect(document.querySelectorAll('[data-badge-scope="row"]')).toHaveLength(3),
    );
    expect(document.querySelectorAll('[data-badge-scope="owner"]')).toHaveLength(1);
  });

  it('"row": แถวที่ไม่มี status_label แสดงสถานะ unknown ไม่โยน error', async () => {
    renderTable({ rows: makeRows(2), labelScope: "row" });
    await waitFor(() =>
      expect(document.querySelectorAll('[data-badge-scope="row"]')).toHaveLength(2),
    );
    const rowBadges = document.querySelectorAll('[data-badge-scope="row"]');
    rowBadges.forEach((b) => expect(b).toHaveAttribute("data-state", "unknown"));
  });
});

describe("DataTable: pagination", () => {
  it("ขนาดหน้า 25: 30 แถวแสดง 25 แถวในหน้าแรก", async () => {
    expect(DATA_TABLE_PAGE_SIZE).toBe(25);
    renderTable({ rows: makeRows(30) });
    await screen.findByRole("grid");
    await waitFor(() => expect(bodyRows()).toHaveLength(25));
    expect(screen.queryByText("เหตุการณ์ที่ 26")).not.toBeInTheDocument();
  });

  it("กดหน้าถัดไปแล้วเห็นแถวที่เหลือ", async () => {
    renderTable({ rows: makeRows(30) });
    await screen.findByRole("grid");
    await userEvent.click(screen.getByRole("button", { name: "ไปหน้าถัดไป" }));
    await waitFor(() => expect(screen.getByText("เหตุการณ์ที่ 26")).toBeInTheDocument());
    expect(bodyRows()).toHaveLength(5);
  });
});

describe("DataTable: ข้อมูลแถวเป็นข้อความ", () => {
  it("ค่าที่มี <script> แสดงเป็นข้อความและไม่สร้าง element script", async () => {
    const rows = [{ id: 1, title: "<script>alert(1)</script>", road: "x" }];
    renderTable({ rows });
    await waitFor(() => expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument());
    expect(document.querySelector("script")).toBeNull();
  });
});

describe("DataTable: คีย์บอร์ดและ axe", () => {
  it("ลูกศรย้ายโฟกัสระหว่างเซลล์ของ grid", async () => {
    renderTable();
    const first = await screen.findByRole("columnheader", { name: /^เหตุการณ์/ });
    first.focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(screen.getByRole("columnheader", { name: /^ถนน/ })).toHaveFocus());
  });

  it("ผ่าน axe ในสถานะ ready, loading, empty และ error", async () => {
    const states: Array<Partial<React.ComponentProps<typeof DataTable>>> = [
      {},
      { rows: makeRows(3, true), labelScope: "row" },
      { loading: true },
      { rows: [] },
      { error: { code: "E-UI-TABLE-01" }, onRetry: () => {} },
    ];
    for (const s of states) {
      const { container, unmount } = renderTable(s);
      await screen.findByTestId(
        s.loading
          ? "data-table-loading"
          : s.error
            ? "data-table-error"
            : s.rows?.length === 0
              ? "data-table-empty"
              : "data-table",
      );
      if (!s.loading && !s.error && s.rows?.length !== 0) await screen.findByRole("grid");
      expect(await seriousViolations(container)).toEqual([]);
      unmount();
    }
  });
});

describe("DataTable: ลำดับ CSS ระหว่าง MUI กับ Tailwind (R-08)", () => {
  it("สไตล์ MUI อยู่ใน @layer mui ที่ประกาศอยู่ใต้ utilities", async () => {
    renderTable();
    await screen.findByRole("grid");
    const css = Array.from(document.querySelectorAll("style"))
      .map((s) => s.textContent ?? "")
      .join("\n");
    expect(css).toContain("@layer mui");
    const ext = readFileSync(path.resolve(__dirname, "../../tokens/extensions.css"), "utf8");
    const order =
      /@layer\s+([^;]+);/
        .exec(ext)?.[1]
        .split(",")
        .map((s) => s.trim()) ?? [];
    expect(order.indexOf("mui")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("mui")).toBeLessThan(order.indexOf("utilities"));
  });

  it("className ที่ใส่ผ่าน prop ไปอยู่ที่ราก (utility ของ Tailwind ใช้กับตารางได้) และ MUI ไม่ใส่ style นอก layer", async () => {
    renderTable({ className: "mt-8" });
    await screen.findByRole("grid");
    expect(screen.getByTestId("data-table")).toHaveClass("mt-8");
    const unlayered = Array.from(document.querySelectorAll("style"))
      .map((s) => s.textContent ?? "")
      .join("\n")
      .split("\n")
      .filter((l) => l.includes(".MuiDataGrid-root") && !l.includes("@layer"));
    expect(unlayered).toEqual([]);
  });
});

describe("DataTableLazy", () => {
  it("โหลด chunk สำเร็จแล้วแสดงตาราง", async () => {
    render(<DataTableLazy rows={makeRows(2)} columns={columns} statusLabel="LIVE" asOf={AS_OF} />);
    expect(await screen.findByRole("grid")).toBeInTheDocument();
  });

  it("chunk โหลดไม่ได้: เห็น E-UI-TABLE-01 แล้วกดลองใหม่จนตารางขึ้น", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const loader = vi
      .fn()
      .mockRejectedValueOnce(new Error("chunk-secret-detail"))
      .mockImplementation(() => import("../DataTable"));
    const Lazy = createDataTableLazy(loader);
    render(<Lazy rows={makeRows(2)} columns={columns} statusLabel="LIVE" asOf={AS_OF} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("E-UI-TABLE-01");
    const logged = log.mock.calls.filter(
      (c) => typeof c[0] === "object" && c[0] !== null && "code" in c[0],
    );
    expect(logged).toEqual([[{ code: "E-UI-TABLE-01", component: "DataTable" }]]);
    await userEvent.click(within(alert).getByRole("button", { name: "ลองใหม่" }));
    expect(await screen.findByRole("grid")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("ลองครบจำนวนแล้วปุ่มเปลี่ยนเป็น [รีโหลดหน้า]", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Lazy = createDataTableLazy(() => Promise.reject(new Error("x")));
    render(<Lazy rows={makeRows(1)} columns={columns} statusLabel="LIVE" asOf={AS_OF} />);
    for (let i = 0; i < 2; i++) {
      await userEvent.click(await screen.findByRole("button", { name: "ลองใหม่" }));
    }
    expect(await screen.findByRole("button", { name: "รีโหลดหน้า" })).toBeInTheDocument();
  });

  it("ระหว่างโหลดแสดง fallback role=status", async () => {
    let release: (m: { default: typeof DataTable }) => void = () => {};
    const Lazy = createDataTableLazy(() => new Promise((res) => (release = res)));
    const { container } = render(
      <Lazy rows={makeRows(1)} columns={columns} statusLabel="LIVE" asOf={AS_OF} />,
    );
    expect(screen.getByRole("status", { name: "กำลังโหลดตาราง" })).toBeInTheDocument();
    expect(await seriousViolations(container)).toEqual([]);
    release({ default: DataTable });
    expect(await screen.findByRole("grid")).toBeInTheDocument();
  });
});
