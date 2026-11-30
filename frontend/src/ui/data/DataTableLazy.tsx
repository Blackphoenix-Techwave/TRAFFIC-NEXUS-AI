import { Suspense, type ComponentType } from "react";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { retryableLazy } from "@/ui/lib/retryable-lazy";
import { UiErrorBoundary } from "@/ui/components/ui-error-boundary";
import { Skeleton } from "@/ui/primitives/skeleton";
import { UI_STRINGS } from "@/ui/strings.th";
import type { DataTableProps } from "./DataTable";

export type { DataTableColumn, DataTableProps, DataTableRow } from "./DataTable";

type Loader = () => Promise<{ default: ComponentType<DataTableProps> }>;

function Fallback() {
  return (
    <div
      role="status"
      aria-label={UI_STRINGS.dataTable.loading}
      aria-busy="true"
      className="flex flex-col gap-2"
    >
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

/** สร้างตัวห่อ lazy จาก loader (แยกไว้ให้เทสต์ส่ง loader ที่ล้มได้) */
export function createDataTableLazy(loader: Loader) {
  const useLazyTable = retryableLazy<DataTableProps>(loader);
  return function DataTableLazy(props: DataTableProps) {
    const { Component, retry, exhausted } = useLazyTable();
    return (
      <UiErrorBoundary
        component="DataTable"
        code={UI_ERROR_CODES.table}
        onRetry={retry}
        exhausted={exhausted}
      >
        <Suspense fallback={<Fallback />}>
          <Component {...props} />
        </Suspense>
      </UiErrorBoundary>
    );
  };
}

/** ทางเข้าเดียวของ DataTable สำหรับ U13: MUI อยู่ใน chunk ui-data ที่โหลดเมื่อใช้งานจริง */
export const DataTableLazy = createDataTableLazy(() => import("./DataTable"));
