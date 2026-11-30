import {
  lazy,
  useCallback,
  useMemo,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from "react";

// React.lazy จำ promise ที่ reject ไว้ตลอด จึงสร้าง lazy() ใหม่ต่อการลองใหม่ (security-design หัวข้อ 7)
export const MAX_LAZY_RETRIES = 2;

export interface RetryableLazy<P> {
  Component: LazyExoticComponent<ComponentType<P>>;
  attempt: number;
  exhausted: boolean;
  retry: () => void;
}

export function retryableLazy<P>(loader: () => Promise<{ default: ComponentType<P> }>) {
  return function useRetryableLazy(): RetryableLazy<P> {
    const [attempt, setAttempt] = useState(0);
    const Component = useMemo(() => lazy(loader), [attempt]); // eslint-disable-line react-hooks/exhaustive-deps
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    return { Component, attempt, exhausted: attempt >= MAX_LAZY_RETRIES, retry };
  };
}
