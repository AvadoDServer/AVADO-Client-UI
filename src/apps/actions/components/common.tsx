/** Building blocks of this app's pages, as in the Rocket Pool and Qtum apps. */
import { useEffect, useState, type ReactNode } from "react";
import { Button, StatusDot, cn } from "../../../components/ui";
import { toChecksumAddress } from "../../../lib/checksum";
import { useMode } from "../../../settings/ModeProvider";
import { explain } from "../lib/texts";

export type NoticeTone = "danger" | "warning" | "success" | "accent" | "neutral";

const NOTICE_BOX: Record<NoticeTone, string> = {
  danger: "border-danger/25 bg-danger-subtle",
  warning: "border-warning/25 bg-warning-subtle",
  success: "border-success/25 bg-success-subtle",
  accent: "border-accent/25 bg-accent-subtle",
  neutral: "border-border bg-bg-subtle",
};

export function Notice({ tone, title, children, live, className }: { tone: NoticeTone; title?: ReactNode; children?: ReactNode; live?: boolean; className?: string }) {
  const role = live ? (tone === "danger" || tone === "warning" ? "alert" : "status") : undefined;
  return (
    <div role={role} className={cn("flex gap-3 rounded-xl border p-4", NOTICE_BOX[tone], className)}>
      <StatusDot tone={tone} className="mt-1.5" />
      <div className="min-w-0 flex-1 text-sm text-fg [overflow-wrap:anywhere]">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn("flex flex-col gap-2", title ? "mt-1" : undefined)}>{children}</div>}
      </div>
    </div>
  );
}

/** Technical details: Advanced mode only, folded away. */
export function TechDetails({ lines }: { lines: Array<string | null | undefined> }) {
  const { isAdvanced } = useMode();
  const all = lines.filter((l): l is string => !!l);
  if (!isAdvanced || all.length === 0) return null;
  return (
    <details className="text-xs text-fg-muted">
      <summary className="cursor-pointer font-medium">Details</summary>
      <ul className="mt-1 flex flex-col gap-1 font-mono [overflow-wrap:anywhere]">
        {all.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </details>
  );
}

export function ErrorNotice({ error, address, children }: { error: unknown; address?: string | null; children?: ReactNode }) {
  const p = explain(error, address ?? null);
  return (
    <Notice tone="danger" title={p.title} live>
      <p>{p.text}</p>
      <TechDetails lines={[p.detail]} />
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </Notice>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline underline-offset-2 hover:no-underline">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function Facts({ rows }: { rows: Array<[ReactNode, ReactNode] | null> }) {
  return (
    <dl className="flex flex-col divide-y divide-border text-sm">
      {rows
        .filter((r) => r !== null)
        .map(([label, value], i) => (
          <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="min-w-0 text-right font-medium tabular-nums text-fg [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** An address in full, with its checksum capitals, so it can be compared with the wallet. */
export function FullAddress({ address }: { address: string }) {
  const full = toChecksumAddress(address);
  // On a phone it breaks in the middle, not wherever the line ends.
  return (
    <span className="font-mono text-[0.8125rem]">
      <span className="inline-block">{full.slice(0, 21)}</span>
      <span className="inline-block">{full.slice(21)}</span>
    </span>
  );
}

/** Copies a text that has to be the same somewhere else (an address, this page's address). */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 2_500);
    return () => clearTimeout(t);
  }, [said]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied");
    } catch {
      // On http the browser gives no clipboard to a page.
      setSaid("Copy it by hand");
    }
  };
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => void copy()}>
        {said ?? label}
      </Button>
      <span role="status" className="sr-only">
        {said ?? ""}
      </span>
    </>
  );
}

/** A line that opens to more. Large enough for a thumb. */
export function More({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <details className={cn("text-sm", className)}>
      <summary className="cursor-pointer py-2.5 font-medium">{title}</summary>
      {children}
    </details>
  );
}
