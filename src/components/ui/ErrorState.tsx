import { RefreshCw, TriangleExclamationPoint } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  extra,
}: {
  title?: ReactNode;
  message: ReactNode;
  onRetry?: () => void;
  extra?: ReactNode;
}) {
  return (
    <div role="alert">
      <EmptyState
        icon={TriangleExclamationPoint}
        title={title}
        actions={
          <>
            {onRetry && (
              <Button variant="primary" onClick={onRetry}>
                <RefreshCw aria-hidden className="size-4" />
                Try again
              </Button>
            )}
            {extra}
          </>
        }
      >
        {message}
      </EmptyState>
    </div>
  );
}
