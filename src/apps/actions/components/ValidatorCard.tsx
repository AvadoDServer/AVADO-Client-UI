import { Badge, Button, Card } from "../../../components/ui";
import type { Action, Validator } from "../api/types";
import { exactEth, shortEth } from "../lib/amount";
import { isShownIn, mayAskAgain, type SentRequest } from "../lib/requests";
import { cardNote, day, shortAddress } from "../lib/texts";
import { TechDetails } from "./common";
import { Progress } from "./Progress";

export interface ValidatorCardProps {
  validator: Validator;
  chainId: number;
  /** The newest request sent from here. While it is under way there is no second one. */
  latest?: SentRequest;
  /** The box is ready to prepare a transaction. */
  ready: boolean;
  /** Set when the action has to open in a tab of its own (inside the Admin): its address. */
  hrefFor?: (action: Action, v: Validator) => string;
  onStart: (action: Action, v: Validator) => void;
  onForget: (id: string) => void;
  onRemove?: () => void;
}

export function ValidatorCard({ validator: v, chainId, latest, ready, hrefFor, onStart, onForget, onRemove }: ValidatorCardProps) {
  const note = cardNote(v);
  const known = v.status !== null;
  const compounding = v.type === "compounding";
  const action: Action | null = note === null && known ? (compounding ? "withdraw" : "compound") : null;
  const available = BigInt(v.availableGwei);
  const queued = BigInt(v.pendingDepositGwei ?? "0");
  // Accepted: it moves to the lines below, as soon as the numbers of this card include it. Until then no button.
  const waiting = latest?.stage === "accepted" && !isShownIn(v, latest);
  const open = latest && latest.stage !== "paid" && (latest.stage !== "accepted" || waiting) ? latest : undefined;
  const underWay = open !== undefined && (waiting || !mayAskAgain(open));
  const href = action && hrefFor?.(action, v);
  const label = action === "withdraw" ? "Take out ETH" : "Switch to compounding";
  const name = v.index !== null ? `Validator ${v.index}` : "New validator";
  return (
    <Card as="section" aria-label={name} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-fg">{name}</h2>
            {compounding && <Badge variant="accent">Compounding</Badge>}
            {v.merging && <Badge variant="warning">Being merged</Badge>}
          </div>
          {known && <p className="mt-1 font-display text-2xl font-bold tabular-nums text-fg">{shortEth(BigInt(v.balanceGwei))} ETH</p>}
          {action === "withdraw" && !underWay && <p className="mt-1 text-sm text-fg">You can take out {shortEth(available)} ETH.</p>}
          {action === "compound" && !underWay && <p className="mt-1 text-sm text-fg-muted">Its rewards are paid to {shortAddress(v.address!)} by themselves.</p>}
          {note && <p className="mt-1 max-w-prose text-sm text-fg-muted">{note}</p>}
        </div>
        {action && !underWay && (
          <Button
            variant={action === "withdraw" ? "primary" : "secondary"}
            disabled={!ready}
            aria-label={`${label}, ${name}${href && ready ? " (opens in a new tab)" : ""}`}
            {...(href && ready ? { as: "a", href, target: "_blank", rel: "noopener" } : { onClick: () => onStart(action, v) })}
          >
            {label}
          </Button>
        )}
      </div>
      {open && (
        <div className="border-t border-border pt-4">
          <Progress request={open} chainId={chainId} onForget={() => onForget(open.id)} />
        </div>
      )}
      {(v.pendingWithdrawals.length > 0 || queued > 0n) && (
        <ul className="flex flex-col gap-1.5 border-t border-border pt-3 text-sm text-fg">
          {v.pendingWithdrawals.map((p, i) => (
            <li key={i}>
              <strong className="tabular-nums">{exactEth(BigInt(p.amountGwei))} ETH</strong> on its way to {v.address ? shortAddress(v.address) : "your wallet"}, around {day(p.time)}
            </li>
          ))}
          {queued > 0n && (
            <li>
              <strong className="tabular-nums">{exactEth(queued)} ETH</strong> on its way into this validator
            </li>
          )}
        </ul>
      )}
      <TechDetails
        lines={[
          v.pubkey,
          v.address && `withdrawal address ${v.address}`,
          v.status && `${v.status}, effective balance ${exactEth(BigInt(v.effectiveGwei))} ETH`,
          v.keyIn.length > 0 ? `key in ${v.keyIn.join(", ")}` : "the key is not on this AVADO",
          v.pendingDepositGwei === null && "the deposit queue could not be read",
        ].map((l) => l || null)}
      />
      {onRemove && (
        <div>
          <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove ${name} from this page`}>
            Remove from this page
          </Button>
        </div>
      )}
    </Card>
  );
}
