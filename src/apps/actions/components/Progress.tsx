import { Button, cn } from "../../../components/ui";
import { exactEth } from "../lib/amount";
import type { SentRequest } from "../lib/requests";
import { day, shortAddress } from "../lib/texts";
import { ExternalLink, Notice, TechDetails } from "./common";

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

/** How a sent request is doing, from the wallet to the payout. */
export function Progress({ request: r, chainId, onForget }: { request: SentRequest; chainId: number; onForget?: () => void }) {
  const link = chainId === 1 ? <ExternalLink href={`https://etherscan.io/tx/${r.hash}`}>See it on Etherscan</ExternalLink> : null;
  const amount = r.amountGwei ? `${exactEth(BigInt(r.amountGwei))} ETH` : "";
  const forget = onForget && (
    <Button variant="secondary" size="sm" onClick={onForget}>
      Remove this note
    </Button>
  );

  if (r.stage === "failed") {
    return (
      <Notice tone="danger" title="The transaction failed" live>
        <p>Nothing changed on your validator. Only the network fee was paid. You can try again.</p>
        <div className="flex flex-wrap items-center gap-3">{link}{forget}</div>
      </Notice>
    );
  }
  if (r.stage === "different") {
    return (
      <Notice tone="danger" title="Your wallet sent something else" live>
        <p>The transaction in your wallet was not this request. Your validator did not change because of it.</p>
        <div className="flex flex-wrap items-center gap-3">{link}{forget}</div>
      </Notice>
    );
  }
  if (r.stage === "ignored") {
    return (
      <Notice tone="danger" title="Ethereum did not accept the request" live>
        <p>The transaction went through, but nothing changed on your validator and no ETH was taken out. Please ask AVADO support before you try again.</p>
        <div className="flex flex-wrap items-center gap-3">{link}{forget}</div>
      </Notice>
    );
  }

  const accepted = r.stage === "accepted" || r.stage === "paid";
  const mined = accepted || r.stage === "processing";
  const at = (done: boolean, before: boolean): StepState => (done ? "done" : before ? "now" : "later");
  const paidLess = r.seen && r.amountGwei && r.seen.split(":")[1] !== r.amountGwei ? exactEth(BigInt(r.seen.split(":")[1])) : null;
  return (
    <div className="flex flex-col gap-4" role="status">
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
          <p>Did you cancel it or speed it up in your wallet? Look at the activity there.</p>
          {forget && <div>{forget}</div>}
        </Notice>
      )}
      {!accepted && <p className="text-sm text-fg-muted">This usually takes a few minutes. You can close this window.</p>}
      {r.stage === "accepted" && r.action === "withdraw" && (
        <p className="text-sm text-fg">
          {paidLess ? `${paidLess} ETH (a little less than you asked for, because the balance had dropped)` : amount} will arrive in {shortAddress(r.address)}. You don't have to do anything, and your validator keeps running.
        </p>
      )}
      {r.stage === "accepted" && r.action === "compound" && (
        <p className="text-sm text-fg">Your validator is compounding now. ETH above 32 is on its way back into it, which can take a while. After that you can take it out here.</p>
      )}
      {r.stage === "paid" && <p className="text-sm text-fg">{paidLess ? `${paidLess} ETH` : amount} should be in {shortAddress(r.address)} now.</p>}
      {link && <p className="text-sm">{link}</p>}
      <TechDetails lines={[r.hash, r.seen && `queue: ${r.seen}`]} />
    </div>
  );
}
