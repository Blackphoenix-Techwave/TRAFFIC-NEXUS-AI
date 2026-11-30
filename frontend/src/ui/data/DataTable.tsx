import { StyledEngineProvider, type SxProps } from "@mui/material/styles";
import {
  DataGrid,
  type DataGridProps,
  type GridColDef,
  type GridRenderCellParams,
} from "@mui/x-data-grid";
import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import type { StatusLabel } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { cn } from "@/ui/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/ui/primitives/alert";
import { Button } from "@/ui/primitives/button";
import { Skeleton } from "@/ui/primitives/skeleton";
import { UI_STRINGS } from "@/ui/strings.th";

const S = UI_STRINGS.dataTable;

export const DATA_TABLE_PAGE_SIZE = 25;
const ROW_HEIGHT = 48;
const SKELETON_ROWS = 8;

/** แถวข้อมูล: `id` จำเป็น; ฟิลด์ `status_label`/`as_of` ของสัญญาใช้เมื่อ labelScope="row" */
export interface DataTableRow {
  id: string | number;
  status_label?: string;
  as_of?: string;
  [field: string]: unknown;
}

/** คอลัมน์แบบย่อ ไม่เปิดชนิดของ MUI ออกนอก ui/data */
export interface DataTableColumn {
  field: string;
  headerName: string;
  width?: number;
  minWidth?: number;
  flex?: number;
  sortable?: boolean;
  /** ไม่ส่ง = DataGrid แสดงค่าของฟิลด์เป็นข้อความ (React escape ให้) */
  renderCell?: (row: DataTableRow) => ReactNode;
}

export interface DataTableProps {
  rows: DataTableRow[];
  columns: DataTableColumn[];
  /** ป้ายสถานะข้อมูลของชุด (เจ้าของป้าย) แสดงเมื่อมีผลลัพธ์ */
  statusLabel: StatusLabel;
  asOf: string;
  loading?: boolean;
  /** มีค่า = สถานะ error; แสดงเฉพาะรหัสข้อผิดพลาด ไม่แสดงข้อความ error ดิบ */
  error?: { code: string } | null;
  emptyText?: string;
  /** ปุ่มทำต่อในสถานะว่าง */
  emptyAction?: { label?: string; onClick: () => void };
  onRetry?: () => void;
  /** "set" = ป้ายเดียวของชุด; "row" = เพิ่มป้ายรายแถวจาก status_label/as_of ของแต่ละแถว */
  labelScope?: "set" | "row";
  label?: string;
  className?: string;
}

// สีและฟอนต์มาจาก CSS variables ของ token ทั้งหมด (ไม่มี hex): ธีมมืดตามคลาส .dark โดยอัตโนมัติ
const gridSx: SxProps = {
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  fontFamily: "var(--font-sans)",
  fontSize: "var(--text-body-sm)",
  color: "var(--foreground)",
  backgroundColor: "var(--card)",
  "--DataGrid-t-color-background-base": "var(--card)",
  "--DataGrid-t-color-border-base": "var(--border)",
  "--DataGrid-t-header-background-base": "var(--muted)",
  "--DataGrid-t-color-foreground-base": "var(--foreground)",
  "--DataGrid-t-color-foreground-muted": "var(--muted-foreground)",
  "& .MuiDataGrid-columnHeaders": { backgroundColor: "var(--muted)" },
  "& .MuiDataGrid-columnHeaderTitle": { fontWeight: 600, color: "var(--foreground)" },
  "& .MuiDataGrid-cell": { borderColor: "var(--border)" },
  "& .MuiDataGrid-footerContainer": { borderColor: "var(--border)", color: "var(--foreground)" },
  "& .MuiTablePagination-root, & .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows":
    {
      color: "var(--foreground)",
      fontFamily: "var(--font-sans)",
    },
  "& .MuiDataGrid-row:hover": { backgroundColor: "var(--color-surface-hover)" },
  "& .MuiDataGrid-cell:focus, & .MuiDataGrid-columnHeader:focus, & .MuiDataGrid-cell:focus-within, & .MuiDataGrid-columnHeader:focus-within":
    { outline: "2px solid var(--ring)", outlineOffset: "-2px" },
  "& .MuiSvgIcon-root": { color: "var(--foreground)" },
};

// ข้อความไทยของ DataGrid เฉพาะส่วนที่ตารางนี้แสดง (แพ็กเกจมี thTH แต่ไม่ export จาก "@mui/x-data-grid/locales")
const PAGE_ARIA: Record<string, string> = {
  first: "ไปหน้าแรก",
  last: "ไปหน้าสุดท้าย",
  next: "ไปหน้าถัดไป",
  previous: "ไปหน้าก่อนหน้า",
};
const LOCALE_TEXT: NonNullable<DataGridProps["localeText"]> = {
  noRowsLabel: "ไม่มีข้อมูล",
  noResultsOverlayLabel: "ไม่พบผลลัพธ์",
  columnMenuLabel: "เมนู",
  columnMenuHideColumn: "ซ่อนคอลัมน์",
  columnMenuUnsort: "ยกเลิกการเรียงลำดับ",
  columnMenuSortAsc: "เรียงจากน้อยไปมาก",
  columnMenuSortDesc: "เรียงจากมากไปน้อย",
  columnHeaderSortIconLabel: "เรียงลำดับ",
  paginationRowsPerPage: "แถวต่อหน้า:",
  paginationDisplayedRows: ({ from, to, count }) => `${from}–${to} จาก ${count}`,
  paginationItemAriaLabel: (type) => PAGE_ARIA[type] ?? type,
};

function toColDef(col: DataTableColumn): GridColDef<DataTableRow> {
  const { renderCell, ...rest } = col;
  return {
    ...rest,
    ...(renderCell
      ? { renderCell: (p: GridRenderCellParams<DataTableRow>) => renderCell(p.row) }
      : {}),
  };
}

function rowStatusColumn(): GridColDef<DataTableRow> {
  return {
    field: "__data_status",
    headerName: S.statusColumn,
    sortable: false,
    minWidth: 220,
    renderCell: (p) => (
      <DataStatusBadge
        kind={p.row.status_label as StatusLabel}
        asOf={p.row.as_of ?? ""}
        badgeScope="row"
        size="sm"
      />
    ),
  };
}

function TableSkeleton() {
  return (
    <div
      role="status"
      aria-label={S.loading}
      aria-busy="true"
      data-testid="data-table-loading"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

/**
 * ตารางข้อมูลของศูนย์วิเคราะห์เหตุ (W10): MUI X DataGrid community ห่อด้วย StyledEngineProvider enableCssLayer
 * เพื่อให้สไตล์ MUI อยู่ใน @layer mui ต่ำกว่า utilities ของ Tailwind (R-08)
 * ห้ามเรียกไฟล์นี้ตรง ๆ จากนอก ui/data ให้ใช้ DataTableLazy (ไม่ดึง MUI เข้า chunk เริ่มต้น)
 */
export default function DataTable({
  rows,
  columns,
  statusLabel,
  asOf,
  loading = false,
  error = null,
  emptyText,
  emptyAction,
  onRetry,
  labelScope = "set",
  label = S.label,
  className,
}: DataTableProps) {
  if (loading) return <TableSkeleton />;

  if (error) {
    return (
      <Alert variant="error" data-testid="data-table-error">
        <div className="flex flex-col gap-2">
          <AlertTitle>{S.errorTitle}</AlertTitle>
          <AlertDescription>
            {S.codeLabel}: <span className="font-mono">{error.code}</span>
          </AlertDescription>
          {onRetry ? (
            <div>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                {S.retry}
              </Button>
            </div>
          ) : null}
        </div>
      </Alert>
    );
  }

  const badge = <DataStatusBadge kind={statusLabel} asOf={asOf} badgeScope="owner" />;

  if (rows.length === 0) {
    return (
      <div className={cn("flex flex-col gap-3", className)} data-testid="data-table-empty">
        {badge}
        <div className="flex flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
          <Inbox aria-hidden="true" className="size-8 text-subtle-foreground" />
          <p className="text-body text-foreground">{emptyText ?? S.emptyDefault}</p>
          {emptyAction ? (
            <Button type="button" variant="outline" size="sm" onClick={emptyAction.onClick}>
              {emptyAction.label ?? S.emptyAction}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const colDefs = columns.map(toColDef);
  if (labelScope === "row") colDefs.push(rowStatusColumn());

  return (
    <div className={cn("flex flex-col gap-3", className)} data-testid="data-table">
      {badge}
      <StyledEngineProvider enableCssLayer>
        <DataGrid<DataTableRow>
          rows={rows}
          columns={colDefs}
          aria-label={label}
          rowHeight={ROW_HEIGHT}
          autoHeight
          disableRowSelectionOnClick
          pagination
          pageSizeOptions={[DATA_TABLE_PAGE_SIZE]}
          initialState={{
            pagination: { paginationModel: { pageSize: DATA_TABLE_PAGE_SIZE, page: 0 } },
          }}
          localeText={LOCALE_TEXT}
          sx={gridSx}
        />
      </StyledEngineProvider>
    </div>
  );
}
