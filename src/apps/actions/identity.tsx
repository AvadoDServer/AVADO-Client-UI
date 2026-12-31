import { cn } from "../../components/ui";

export const APP_TITLE = "Validator Actions";

/** Logo tile + app name: the sidebar brand and the phone top bar. */
export function ActionsIdentity({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent", size === "md" ? "h-10 w-10" : "h-8 w-8")}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 14V3M7.5 7.5 12 3l4.5 4.5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
        </svg>
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className={cn("truncate font-display font-bold tracking-tight text-fg", size === "md" ? "text-lg" : "text-base")}>{APP_TITLE}</span>
        <span className="truncate text-xs font-medium text-fg-muted">Ethereum</span>
      </span>
    </span>
  );
}
