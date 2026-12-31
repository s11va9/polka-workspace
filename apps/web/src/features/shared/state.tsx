import { tr } from "@polka/ui/locale";
import type { ReactNode } from "react";
import { AlertCircle, Inbox, LoaderCircle } from "lucide-react";
import { ShadcnButton } from "@polka/ui/shadcn";

export function State({
  kind,
  title,
  children,
  onRetry,
  retrying = false,
  retryLabel = tr("Повторить"),
}: {
  kind: "loading" | "empty" | "error";
  title: string;
  children?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  retryLabel?: string;
}) {
  const Icon = kind === "loading" ? LoaderCircle : kind === "error" ? AlertCircle : Inbox;
  return (
    <div
      className={`shell-state shell-state-${kind}`}
      role={kind === "error" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      aria-busy={kind === "loading" || retrying}
    >
      <Icon size={20} aria-hidden="true" />
      <div>
        <p className="shell-state-title">{title}</p>
        {children && <p className="shell-state-description">{children}</p>}
      </div>
      {onRetry && (
        <ShadcnButton type="button" variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
          {retryLabel}
        </ShadcnButton>
      )}
    </div>
  );
}
