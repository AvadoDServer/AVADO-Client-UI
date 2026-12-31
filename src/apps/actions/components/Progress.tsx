import { Button, cn } from "../../../components/ui";
import { exactEth } from "../lib/amount";
import type { SentRequest } from "../lib/requests";
import { day, shortAddress } from "../lib/texts";
import { ExternalLink, Notice, TechDetails, type NoticeTone } from "./common";

type StepState = "done" | "now" | "later";

function Step({ state, children }: { state: StepState; children: string }) {
  return (
    <li className="flex items-center gap-3 text-sm" aria-current={state === "now" ? "step" : undefined}>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
          state === "done" ? "bg-success-solid text-success-fg" : state === "now" ? "animate-pulse-soft bg-accent text-accent-fg" : "bg-fg/[0.08] text-fg-muted",
        )}
      >
        {state === "done" ? "✓" : ""}
      </span>
      <span className={state === "later" ? "text-fg-muted" : "font-medium text-fg"}>
        {children}
        <span className="sr-only">{state === "done" ? " (done)" : state === "now" ? " (in progress)" : ""}</span>
      </span>
    </li>
  );
}

/** How a request ended when it did not simply work. */
function ended(r: SentRequest): { tone: NoticeTone; title: string; text: string } | null {
  const later = r.final ? "You can try again." : "You can try again in about 15 minutes, when Ethereum has made this final.";
  const withdraw = r.action === "withdraw";
  switch (r.stage) {
    case "failed":
      return { tone: "danger", title: "The transaction failed", text: `Nothing changed on your validator. Only the network fee was paid. ${later}` };
    case "cancelled":
      return { tone: "neutral", title: "Cancelled", text: `Another transaction in your wallet took its place, so this request did not go through. ${later}` };
    case "different":
      return { tone: "danger", title: "Your wallet sent something else", text: `The transaction in your wallet was not this request, so this page cannot follow it. ${later}` };
    case "ignored":
      return { tone: "danger", title: "Ethereum did not accept the request", text: `The transaction went through, but ${withdraw ? "no ETH was taken out" : "your validator did not switch to compounding"}. Please ask AVADO support before you try again.` };
    case "unknown":
      return {
        tone: "warning",
        title: "Your AVADO can't tell how this ended",
        text: withdraw ? "The transaction went through. Look on Etherscan under Withdrawals whether the ETH arrived." : "The transaction went through. When your validator has switched, it says Compounding next to its number.",
      };
    default:
      return null;
  }
}

/** How a sent request is doing, from the wallet to the payout. */
export function Progress({ request: r, chainId, onForget }: { request: SentRequest; chainId: number; onForget?: () => void }) {
  const etherscan = r.action === "withdraw" && (r.stage === "unknown" || r.stage === "paid") ? `address/${r.address}#withdrawals` : `tx/${r.hash}`;
  const link = chainId === 1 ? <ExternalLink href={`https://etherscan.io/${etherscan}`}>See it on Etherscan</ExternalLink> : null;
  const amount = r.amountGwei ? `${exactEth(BigInt(r.amountGwei))} ETH` : "";
  const forget = onForget && (
    <Button variant="secondary" size="sm" onClick={onForget}>
      Remove this note
    </Button>
  );

  const end = ended(r);
  if (end) {
    return (
      <Notice tone={end.tone} title={end.title} live>
        <p>{end.text}</p>
        <div className="flex flex-wrap items-center gap-3">
          {link}
          {/* Until its block is final the request can still come back: keep the note, it holds the button back. */}
          {r.final && forget}
        </div>
        <TechDetails lines={[r.hash]} />
      </Notice>
    );
  }

  const accepted = r.stage === "accepted" || r.stage === "paid";
  const mined = accepted || r.stage === "processing";
  const at = (done: boolean, before: boolean): StepState => (done ? "done" : before ? "now" : "later");
  const paidLess = r.seen && r.amountGwei && r.seen.split(":")[1] !== r.amountGwei ? exactEth(BigInt(r.seen.split(":")[1])) : null;
  const says =
    r.stage === "paid"
      ? `${paidLess ? `${paidLess} ETH` : amount} should be in ${shortAddress(r.address)} now.`
      : r.stage === "accepted" && r.action === "withdraw"
        ? `${paidLess ? `${paidLess} ETH (a little less than you asked for, because the balance had dropped)` : amount} will arrive in ${shortAddress(r.address)}. You don't have to do anything, and your validator keeps running.`
        : r.stage === "accepted"
          ? "Your validator is compounding now. Any ETH above 32 waits in Ethereum's queue first. Once it is back in the balance, you can take it out here."
          : "Ethereum usually accepts the request within a few minutes. You can close this page.";
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-3">
        <Step state="done">Sent from your wallet</Step>
        <Step state={at(mined, true)}>In a block</Step>
        <Step state={at(accepted, mined)}>Accepted by Ethereum</Step>
        {r.action === "withdraw" && (
          <Step state={at(r.stage === "paid", accepted)}>{r.stage === "paid" ? "Paid out" : r.payoutTime ? `Paid out around ${day(r.payoutTime)}` : "Paid out"}</Step>
        )}
      </ol>
      {r.stage === "not-found" && Date.now() - r.sentAt > 15 * 60_000 && (
        <Notice tone="warning" title="Your AVADO does not see this transaction">
          <p>Look at the activity in your wallet. If you cancelled it there, remove this note.</p>
          {forget && <div>{forget}</div>}
        </Notice>
      )}
      <p role="status" className={cn("text-sm", accepted ? "text-fg" : "text-fg-muted")}>
        {says}
      </p>
      {link && <p className="text-sm">{link}</p>}
      <TechDetails lines={[r.hash, r.seen && `queue: ${r.seen}`]} />
    </div>
  );
}
