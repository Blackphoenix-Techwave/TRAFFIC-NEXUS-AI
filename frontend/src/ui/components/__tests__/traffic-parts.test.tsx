import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import {
  ErrorText,
  InfoList,
  LiveBadge,
  PageDots,
  Stepper,
  TimeBadge,
  TrafficLegend,
} from "../display-parts";
import { EtaRange } from "../eta-range";
import { BackLink, FooterCTA, SearchField, TextButton } from "../navigation-parts";
import { StatusBadge, type Status } from "../status-badge";
import { TrafficStrip } from "../traffic-strip";

describe("StatusBadge / EtaRange / TrafficStrip / TrafficLegend", () => {
  it.each<[Status, string]>([
    ["free", "●"],
    ["heavy", "▲"],
    ["jam", "■"],
    ["pending", "◆"],
    ["resolved", "✓"],
  ])("สถานะ %s มีสัญลักษณ์ที่ซ่อนจาก screen reader คู่กับข้อความ", (status, symbol) => {
    render(<StatusBadge status={status}>ข้อความ</StatusBadge>);
    const el = screen.getByText("ข้อความ").closest("span[data-slot]") as HTMLElement;
    expect(el).toHaveTextContent(`${symbol}ข้อความ`);
    expect(el.querySelector("[aria-hidden='true']")).toHaveTextContent(symbol);
  });

  it("EtaRange แสดงเป็นช่วงเสมอพร้อมหน่วย", () => {
    render(<EtaRange min={32} max={38} />);
    expect(screen.getByText(/32–38/)).toHaveTextContent("32–38 นาที");
  });

  it("TrafficStrip ซ่อนแถบจาก screen reader และมีข้อความสรุป", () => {
    const { container } = render(
      <TrafficStrip
        segments={[
          { level: "free", weight: 2 },
          { level: "heavy", weight: 1 },
          { level: "jam", weight: 1 },
        ]}
        summary="heavy"
      />,
    );
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByText("▲ หนาแน่น")).toBeInTheDocument();
    const heavy = container.querySelectorAll("[aria-hidden='true'] > span")[1] as HTMLElement;
    expect(heavy.style.backgroundImage).toContain("--tn-queue-pattern-2");
  });

  it("TrafficLegend เป็นข้อความครบสามระดับ", () => {
    render(<TrafficLegend />);
    expect(screen.getByText("● ลื่นไหล ▲ หนาแน่น (เส้นประ) ■ ติดขัด (เส้นหนา)")).toBeInTheDocument();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <StatusBadge status="official">หน่วยงานแจ้ง</StatusBadge>
        <EtaRange min={1} max={2} />
        <TrafficStrip segments={[{ level: "jam", weight: 1 }]} summary="jam" />
        <TrafficLegend />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("ส่วนแสดงผลเล็ก", () => {
  it("TimeBadge: 0 = ตอนนี้ และ n = อีก n นาที", () => {
    const { rerender } = render(<TimeBadge minutes={0} />);
    expect(screen.getByTestId("time-badge")).toHaveTextContent("ตอนนี้");
    rerender(<TimeBadge minutes={10} />);
    expect(screen.getByTestId("time-badge")).toHaveTextContent("อีก 10 นาที");
  });

  it("LiveBadge และ ErrorText (role=alert ผูก id)", () => {
    render(
      <>
        <LiveBadge />
        <ErrorText id="e1">เวลาไม่ถูกต้อง</ErrorText>
      </>,
    );
    expect(screen.getByTestId("live-badge")).toHaveTextContent("LIVE");
    expect(screen.getByRole("alert")).toHaveAttribute("id", "e1");
  });

  it("InfoList ใช้ dl/dt/dd", () => {
    const { container } = render(<InfoList items={[{ label: "ระยะ", value: "450 ม." }]} />);
    expect(container.querySelector("dl dt")).toHaveTextContent("ระยะ");
    expect(container.querySelector("dl dd")).toHaveTextContent("450 ม.");
  });

  it("PageDots: จุดเป็น tab ชื่อ ขั้นที่ n จาก m และเรียก onSelect", () => {
    const onSelect = vi.fn();
    render(<PageDots count={3} index={1} onSelect={onSelect} />);
    expect(screen.getByRole("tab", { name: "ขั้นที่ 2 จาก 3" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("tab", { name: "ขั้นที่ 3 จาก 3" }));
    expect(onSelect).toHaveBeenCalledWith(2);
    expect(screen.getAllByRole("tab")[0].className).toContain("size-8");
  });

  it("Stepper: ข้อความขั้นและ progressbar มีชื่อ", () => {
    render(<Stepper step={2} total={3} title="ตำแหน่ง" />);
    expect(screen.getByText("ขั้นที่ 2 จาก 3 · ตำแหน่ง")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "ความคืบหน้าการรายงาน" })).toBeInTheDocument();
  });

  it("Stepper จำกัดค่าให้อยู่ในช่วง", () => {
    render(<Stepper step={9} total={3} />);
    expect(screen.getByText("ขั้นที่ 3 จาก 3")).toBeInTheDocument();
  });
});

describe("ส่วนนำทาง", () => {
  it("BackLink: ชื่อสำหรับ screen reader และใช้ linkComponent", () => {
    const Link = ({ href, children, ...r }: { href: string; children?: React.ReactNode }) => (
      <a href={href} data-custom="1" {...r}>
        {children}
      </a>
    );
    render(
      <BackLink href="/" label="กลับไปหน้าแผนที่" linkComponent={Link}>
        แผนที่
      </BackLink>,
    );
    const a = screen.getByRole("link", { name: "กลับไปหน้าแผนที่" });
    expect(a).toHaveAttribute("data-custom", "1");
    expect(a).toHaveAttribute("href", "/");
  });

  it("BackLink ที่ href ไม่ปลอดภัยไม่เป็นลิงก์", () => {
    render(
      <BackLink href="javascript:alert(1)" label="กลับ">
        กลับ
      </BackLink>,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("TextButton เป็นปุ่มสูง ≥ 44px", () => {
    const onClick = vi.fn();
    render(<TextButton onClick={onClick}>แก้ไข</TextButton>);
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole("button").className).toContain("min-h-11");
  });

  it("SearchField: โหมดลิงก์และโหมดช่องกรอก", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SearchField href="/route" label="จะไปไหน? ดูเวลาและเส้นทาง" />);
    expect(screen.getByRole("link", { name: "จะไปไหน? ดูเวลาและเส้นทาง" })).toHaveAttribute(
      "href",
      "/route",
    );
    rerender(<SearchField value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "ค้นหาสถานที่" }), {
      target: { value: "ตลาด" },
    });
    expect(onChange).toHaveBeenCalledWith("ตลาด");
  });

  it("FooterCTA: เป็นลิงก์เมื่อมี href และเป็นปุ่มเมื่อมี onClick", () => {
    const onClick = vi.fn();
    const { rerender } = render(<FooterCTA href="/done">เสร็จ</FooterCTA>);
    expect(screen.getByRole("link", { name: "เสร็จ" })).toHaveAttribute("href", "/done");
    rerender(<FooterCTA onClick={onClick}>เสร็จ</FooterCTA>);
    fireEvent.click(screen.getByRole("button", { name: "เสร็จ" }));
    expect(onClick).toHaveBeenCalled();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <BackLink href="/" label="กลับ">
          แผนที่
        </BackLink>
        <PageDots count={2} index={0} />
        <Stepper step={1} total={3} />
        <SearchField value="" onChange={() => {}} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
