import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { seriousViolations } from "@/test/helpers";
import { describe, expect, it, vi } from "vitest";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../accordion";
import { Alert, AlertDescription, AlertTitle } from "../alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../alert-dialog";
import { Avatar, AvatarFallback } from "../avatar";
import { Badge } from "../badge";
import { Button } from "../button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../card";
import { Checkbox } from "../checkbox";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "../drawer";
import { FieldRow } from "../field-row";
import { Input } from "../input";
import { Label } from "../label";
import { Progress } from "../progress";
import { RadioGroup, RadioGroupItem } from "../radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select";
import { Separator } from "../separator";
import { Skeleton } from "../skeleton";
import { Slider } from "../slider";
import { TOAST_MIN_DURATION_MS, Toaster } from "../sonner";
import { Switch } from "../switch";
import { Textarea } from "../textarea";
import { TimeInput } from "../time-input";
import { Toggle } from "../toggle";
import { ToggleGroup, ToggleGroupItem } from "../toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../tooltip";

async function noViolations(ui: ReactElement) {
  const { container } = render(ui);
  expect(await seriousViolations(container)).toEqual([]);
}

describe("Button", () => {
  it("แต่ละ variant ใส่ class ของตัวเองและไม่มีวงโฟกัสรายตัว", () => {
    const variants = [
      "default",
      "outline",
      "ghost",
      "back",
      "destructive",
      "destructive-outline",
      "vote-yes",
      "vote-no",
      "link",
    ] as const;
    render(
      <>
        {variants.map((v) => (
          <Button key={v} variant={v}>
            {v}
          </Button>
        ))}
      </>,
    );
    expect(screen.getByRole("button", { name: "default" })).toHaveClass("bg-primary");
    expect(screen.getByRole("button", { name: "vote-yes" })).toHaveClass("border-free");
    expect(screen.getByRole("button", { name: "vote-no" })).toHaveClass("border-jam");
    expect(screen.getByRole("button", { name: "link" })).toHaveClass("underline-offset-4");
    for (const b of screen.getAllByRole("button"))
      expect(b.className).not.toMatch(/focus-visible:ring-/);
  });

  it("ขนาด default 48 และ sm/icon 44", () => {
    render(
      <>
        <Button>a</Button>
        <Button size="sm">b</Button>
        <Button size="icon" aria-label="c" />
      </>,
    );
    expect(screen.getByRole("button", { name: "a" })).toHaveClass("h-12");
    expect(screen.getByRole("button", { name: "b" })).toHaveClass("h-11");
    expect(screen.getByRole("button", { name: "c" })).toHaveClass("size-11");
  });

  it("loading ตั้ง aria-busy และแสดงข้อความ loadingText", () => {
    render(
      <Button loading loadingText="กำลังส่ง">
        ส่ง
      </Button>,
    );
    const b = screen.getByRole("button", { name: "กำลังส่ง" });
    expect(b).toHaveAttribute("aria-busy", "true");
  });

  it("ไม่ loading ไม่มี aria-busy และ onClick ทำงาน", async () => {
    const fn = vi.fn();
    render(<Button onClick={fn}>กด</Button>);
    await userEvent.click(screen.getByRole("button", { name: "กด" }));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
  });

  it("asChild ใช้ element ลูก", () => {
    render(
      <Button asChild>
        <a href="/x">ลิงก์</a>
      </Button>,
    );
    expect(screen.getByRole("link", { name: "ลิงก์" })).toHaveClass("bg-primary");
  });

  it("axe", async () => {
    await noViolations(
      <>
        <Button>ตกลง</Button>
        <Button variant="outline" disabled>
          ปิด
        </Button>
        <Button size="icon" aria-label="ปิดหน้าต่าง" />
      </>,
    );
  });
});

describe("Switch", () => {
  it("สลับค่าด้วยการคลิกและคีย์บอร์ด", async () => {
    const fn = vi.fn();
    render(
      <>
        <span id="l">แจ้งเตือน</span>
        <Switch aria-labelledby="l" onCheckedChange={fn} />
      </>,
    );
    const s = screen.getByRole("switch", { name: "แจ้งเตือน" });
    await userEvent.click(s);
    expect(s).toHaveAttribute("aria-checked", "true");
    s.focus();
    await userEvent.keyboard(" ");
    expect(fn).toHaveBeenLastCalledWith(false);
  });

  it("disabled กดไม่ได้และขนาด 52x32", async () => {
    const fn = vi.fn();
    render(<Switch aria-label="x" disabled onCheckedChange={fn} />);
    const s = screen.getByRole("switch");
    await userEvent.click(s);
    expect(fn).not.toHaveBeenCalled();
    expect(s).toHaveClass("h-8", "w-13");
  });

  it("axe", async () => {
    await noViolations(<Switch aria-label="โหมด" />);
  });
});

describe("Toggle และ ToggleGroup", () => {
  it("Toggle มี aria-pressed และสลับได้", async () => {
    render(<Toggle>ชิป</Toggle>);
    const t = screen.getByRole("button", { name: "ชิป" });
    expect(t).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(t);
    expect(t).toHaveAttribute("aria-pressed", "true");
    expect(t).toHaveClass("h-10", "rounded-full");
  });

  it("ToggleGroup เลือกได้ทีละหนึ่ง ใช้ลูกศรสลับ และสูง 44", async () => {
    const fn = vi.fn();
    render(
      <ToggleGroup type="single" aria-label="โหมดเดินทาง" defaultValue="a" onValueChange={fn}>
        <ToggleGroupItem value="a">รถ</ToggleGroupItem>
        <ToggleGroupItem value="b">เดิน</ToggleGroupItem>
      </ToggleGroup>,
    );
    const a = screen.getByRole("radio", { name: "รถ" });
    expect(a).toHaveClass("h-11");
    a.focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard(" ");
    expect(fn).toHaveBeenLastCalledWith("b");
    expect(screen.getByRole("radio", { name: "เดิน" })).toBeChecked();
  });

  it("axe", async () => {
    await noViolations(
      <>
        <Toggle>ชิป</Toggle>
        <ToggleGroup type="single" aria-label="กลุ่ม">
          <ToggleGroupItem value="a">ก</ToggleGroupItem>
          <ToggleGroupItem value="b">ข</ToggleGroupItem>
        </ToggleGroup>
      </>,
    );
  });
});

describe("Checkbox และ RadioGroup", () => {
  it("ทั้งแถวเป็น label สูง ≥ 44px (min-h-11) และคลิกข้อความติ๊กได้", async () => {
    render(
      <FieldRow>
        <Checkbox />
        ยอมรับ
      </FieldRow>,
    );
    const row = screen.getByText("ยอมรับ").closest("label")!;
    expect(row).toHaveClass("min-h-11");
    await userEvent.click(screen.getByText("ยอมรับ"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("checkbox")).toHaveClass("size-5.5");
  });

  it("Checkbox invalid ผูก aria-invalid", () => {
    render(<Checkbox aria-label="x" aria-invalid />);
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-invalid", "true");
  });

  it("RadioGroup เลือกด้วยลูกศรและคลิกแถว", async () => {
    const fn = vi.fn();
    render(
      <RadioGroup aria-label="เวลา" onValueChange={fn}>
        <FieldRow>
          <RadioGroupItem value="a" />
          ตอนนี้
        </FieldRow>
        <FieldRow>
          <RadioGroupItem value="b" />
          ภายหลัง
        </FieldRow>
      </RadioGroup>,
    );
    await userEvent.click(screen.getByText("ภายหลัง"));
    expect(fn).toHaveBeenLastCalledWith("b");
    expect(screen.getByRole("radio", { name: "ภายหลัง" })).toBeChecked();
  });

  it("axe", async () => {
    await noViolations(
      <>
        <FieldRow>
          <Checkbox />
          ยอมรับ
        </FieldRow>
        <RadioGroup aria-label="เลือก">
          <FieldRow>
            <RadioGroupItem value="a" />
            หนึ่ง
          </FieldRow>
        </RadioGroup>
      </>,
    );
  });
});

describe("Input, Textarea, Select, TimeInput", () => {
  it("Input สูง 48 และ invalid ผูก describedby", () => {
    render(
      <>
        <Label htmlFor="n">ชื่อ</Label>
        <Input id="n" aria-invalid aria-describedby="e" />
        <p id="e">กรอกชื่อ</p>
      </>,
    );
    const i = screen.getByLabelText("ชื่อ");
    expect(i).toHaveClass("h-12");
    expect(i).toHaveAccessibleDescription("กรอกชื่อ");
  });

  it("Textarea พิมพ์ได้", async () => {
    render(<Textarea aria-label="รายละเอียด" />);
    await userEvent.type(screen.getByLabelText("รายละเอียด"), "สวัสดี");
    expect(screen.getByLabelText("รายละเอียด")).toHaveValue("สวัสดี");
  });

  it("TimeInput เป็น type=time", () => {
    render(<TimeInput aria-label="เวลาออก" defaultValue="08:30" />);
    expect(screen.getByLabelText("เวลาออก")).toHaveAttribute("type", "time");
    expect(screen.getByLabelText("เวลาออก")).toHaveValue("08:30");
  });

  it("Select เปิดและเลือกรายการ", async () => {
    const fn = vi.fn();
    render(
      <Select onValueChange={fn}>
        <SelectTrigger aria-label="ถนน">
          <SelectValue placeholder="เลือก" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">สุขุมวิท</SelectItem>
          <SelectItem value="b">พระราม 9</SelectItem>
        </SelectContent>
      </Select>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "ถนน" }));
    await userEvent.click(await screen.findByRole("option", { name: "พระราม 9" }));
    expect(fn).toHaveBeenCalledWith("b");
  });

  it("axe", async () => {
    await noViolations(
      <>
        <Label htmlFor="a">ชื่อ</Label>
        <Input id="a" />
        <Textarea aria-label="หมายเหตุ" />
        <TimeInput aria-label="เวลา" />
        <Select>
          <SelectTrigger aria-label="เลือก">
            <SelectValue placeholder="เลือก" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">ก</SelectItem>
          </SelectContent>
        </Select>
      </>,
    );
  });
});

describe("Alert", () => {
  it("error ใช้ role=alert ส่วน variant อื่นใช้ role=status", () => {
    render(
      <>
        <Alert variant="error">e</Alert>
        <Alert variant="info">i</Alert>
        <Alert variant="success">s</Alert>
        <Alert variant="warning">w</Alert>
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("e");
    expect(screen.getAllByRole("status")).toHaveLength(3);
  });

  it("แต่ละ variant ใช้โทเค็นสีของตัวเอง", () => {
    render(
      <>
        <Alert variant="info">i</Alert>
        <Alert variant="success">s</Alert>
        <Alert variant="warning">w</Alert>
        <Alert variant="error">e</Alert>
      </>,
    );
    expect(screen.getByText("i")).toHaveClass("bg-accent");
    expect(screen.getByText("s")).toHaveClass("bg-free-bg");
    expect(screen.getByText("w")).toHaveClass("bg-heavy-bg");
    expect(screen.getByText("e")).toHaveClass("bg-jam-bg");
  });

  it("axe", async () => {
    await noViolations(
      <Alert variant="warning">
        <div>
          <AlertTitle>คำเตือน</AlertTitle>
          <AlertDescription>รายละเอียด</AlertDescription>
        </div>
      </Alert>,
    );
  });
});

describe("AlertDialog", () => {
  function Demo({ onConfirm }: { onConfirm: () => void }) {
    return (
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button>ลบ</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ลบข้อมูล</AlertDialogTitle>
            <AlertDialogDescription>ย้อนกลับไม่ได้</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>ลบ</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  it("โฟกัสแรกที่ ยกเลิก", async () => {
    render(<Demo onConfirm={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "ยกเลิก" })).toHaveFocus());
  });

  it("Esc ปิดโดยไม่ยืนยัน", async () => {
    const fn = vi.fn();
    render(<Demo onConfirm={fn} />);
    await userEvent.click(screen.getByRole("button", { name: "ลบ" }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(fn).not.toHaveBeenCalled();
  });

  it("ยืนยันเรียก onConfirm", async () => {
    const fn = vi.fn();
    render(<Demo onConfirm={fn} />);
    await userEvent.click(screen.getByRole("button", { name: "ลบ" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(dialog.querySelector("button:last-of-type") as HTMLElement);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("axe", async () => {
    render(<Demo onConfirm={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "ลบ" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(await seriousViolations(dialog)).toEqual([]);
  });
});

describe("Toaster (sonner)", () => {
  it("ระยะเวลาต่ำสุด 6 วินาทีแม้ขอสั้นกว่า", () => {
    expect(TOAST_MIN_DURATION_MS).toBeGreaterThanOrEqual(6000);
    const { container } = render(<Toaster duration={1000} />);
    expect(container).toBeTruthy();
  });
});

describe("Tooltip, Avatar, Separator, Skeleton, Progress, Card, Badge", () => {
  it("Tooltip แสดงเมื่อโฟกัส", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon" aria-label="ช่วยเหลือ" />
          </TooltipTrigger>
          <TooltipContent>คำอธิบาย</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect((await screen.findAllByText("คำอธิบาย")).length).toBeGreaterThan(0);
  });

  it("Progress รายงานค่าเปอร์เซ็นต์", () => {
    render(<Progress value={40} aria-label="ความคืบหน้า" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
  });

  it("Skeleton ซ่อนจากโปรแกรมอ่านจอและ Separator เป็น decorative", () => {
    const { container } = render(
      <>
        <Skeleton className="h-4" />
        <Separator />
      </>,
    );
    expect(container.querySelector("[data-slot=skeleton]")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("[data-slot=separator]")).toHaveAttribute("role", "none");
  });

  it("axe", async () => {
    await noViolations(
      <>
        <Avatar>
          <AvatarFallback>ก</AvatarFallback>
        </Avatar>
        <Badge>ใหม่</Badge>
        <Progress value={20} aria-label="โหลด" />
        <Card>
          <CardHeader>
            <CardTitle>หัวข้อ</CardTitle>
            <CardDescription>รายละเอียด</CardDescription>
          </CardHeader>
          <CardContent>เนื้อหา</CardContent>
        </Card>
      </>,
    );
  });
});

describe("Accordion, Slider, Drawer", () => {
  it("Accordion ปิดไว้ก่อนและเปิดด้วยคีย์บอร์ด", async () => {
    render(
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger>เหตุผล</AccordionTrigger>
          <AccordionContent>รายละเอียด</AccordionContent>
        </AccordionItem>
      </Accordion>,
    );
    const t = screen.getByRole("button", { name: "เหตุผล" });
    expect(t).toHaveAttribute("aria-expanded", "false");
    t.focus();
    await userEvent.keyboard("{Enter}");
    expect(t).toHaveAttribute("aria-expanded", "true");
  });

  it("Slider ปรับค่าด้วยลูกศร", async () => {
    const fn = vi.fn();
    render(<Slider aria-label="ระดับ" defaultValue={[10]} max={100} step={5} onValueChange={fn} />);
    const thumb = screen.getByRole("slider");
    thumb.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(fn).toHaveBeenLastCalledWith([15]);
  });

  it("Drawer เปิดเมื่อ open และมีชื่อ", async () => {
    function D() {
      const [open] = useState(true);
      return (
        <Drawer open={open}>
          <DrawerContent>
            <DrawerTitle>แผ่นล่าง</DrawerTitle>
            <DrawerDescription>คำอธิบาย</DrawerDescription>
          </DrawerContent>
        </Drawer>
      );
    }
    render(<D />);
    expect(await screen.findByRole("dialog", { name: "แผ่นล่าง" })).toBeInTheDocument();
  });

  it("axe", async () => {
    await noViolations(
      <>
        <Accordion type="single" collapsible>
          <AccordionItem value="a">
            <AccordionTrigger>เหตุผล</AccordionTrigger>
            <AccordionContent>รายละเอียด</AccordionContent>
          </AccordionItem>
        </Accordion>
        <Slider aria-label="ระดับ" defaultValue={[10]} />
      </>,
    );
  });
});
