import { Component, type ReactNode } from "react";
import { UI_ERROR_CODES, type UiErrorCode } from "@/ui/lib/errors";
import { Alert, AlertDescription, AlertTitle } from "@/ui/primitives/alert";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

export interface UiErrorBoundaryProps {
  component: string;
  code?: UiErrorCode;
  /** เรียกเมื่อกด [ลองใหม่] (เช่น `retry` ของ retryableLazy) ก่อน reset state ของ boundary */
  onRetry?: () => void;
  /** true = ปุ่มเปลี่ยนเป็น [รีโหลดหน้า] (ลองครบแล้ว) */
  exhausted?: boolean;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

// NFR7.1, NFR12.1: log เฉพาะ { code, component } ครั้งเดียว ไม่มีข้อความ stack หรือพิกัด
export class UiErrorBoundary extends Component<UiErrorBoundaryProps, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch() {
    console.error({
      code: this.props.code ?? UI_ERROR_CODES.unknown,
      component: this.props.component,
    });
  }

  private handleRetry = () => {
    if (this.props.exhausted) {
      window.location.reload();
      return;
    }
    this.props.onRetry?.();
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    const code = this.props.code ?? UI_ERROR_CODES.unknown;
    const s = UI_STRINGS.errorBoundary;
    return (
      <Alert variant="error">
        <div className="flex flex-col gap-2">
          <AlertTitle>{s.title}</AlertTitle>
          <AlertDescription>
            {s.codeLabel}: <span className="font-mono">{code}</span>
          </AlertDescription>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={this.handleRetry}>
              {this.props.exhausted ? s.reload : s.retry}
            </Button>
          </div>
        </div>
      </Alert>
    );
  }
}
