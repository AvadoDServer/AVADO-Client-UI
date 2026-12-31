import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input, Modal, Skeleton } from "../../../components/ui";
import { useActionsApi } from "../api/ApiProvider";
import { RefusedError, type Action, type Prepared, type Validator } from "../api/types";
import { costEth, exactEth, GWEI_PER_ETH, parseEth, shortEth } from "../lib/amount";
import { isFramed } from "../lib/place";
import { mayAskAgain } from "../lib/requests";
import { useRequests } from "../lib/RequestsProvider";
import { forget, hold, useSigningState, type SigningState } from "../lib/signing";
import { amountError as amountText, day, shortAddress } from "../lib/texts";
import { verifyTx } from "../lib/verifyTx";
import { connect, findWallets, nonceOf, send, stillConnected, switchChain, WalletError, type Wallet } from "../lib/wallet";
import { CopyButton, ErrorNotice, ExternalLink, Facts, FullAddress, More, Notice, TechDetails } from "./common";
import { Progress } from "./Progress";

type Step = "amount" | "check" | "wallet" | "progress";
type Phase = "idle" | "connecting" | "signing";

export interface RequestDialogProps {
  action: Action;
  validator: Validator;
  chainId: number;
  onClose: () => void;
}

/** What always stays in a validator. `availableGwei` is what is above it, without the withdrawals on their way. */
const MIN_GWEI = 32n * GWEI_PER_ETH;

/** Costs and dates move a little all the time. This much more, and the owner has to see it first. */
function changed(seen: Prepared, now: Prepared): boolean {
  if (!now.enoughForFee || now.costWei === null || seen.costWei === null) return true;
  const allowed = (BigInt(seen.costWei) * 3n) / 2n + 5n * 10n ** 13n;
  const later = (now.payout?.time ?? 0) - (seen.payout?.time ?? 0);
  return BigInt(now.costWei) > allowed || later > 2 * 86_400_000;
}

/** One request from start to end: amount, check, wallet, progress. */
export function RequestDialog({ action, validator: v, chainId, onClose }: RequestDialogProps) {
  const api = useActionsApi();
  const requests = useRequests();
  const signing = useSigningState(v.pubkey);
  const withdraw = action === "withdraw";
  /** The balance moves all the time: the last check may know a newer one than the list. */
  const [max, setMax] = useState(BigInt(v.availableGwei));

  const [step, setStep] = useState<Step>(withdraw ? "amount" : "check");
  const [text, setText] = useState("");
  const [amountProblem, setAmountProblem] = useState<string | null>(null);
  /** What is on the check page. The wallet gets exactly this, or nothing. */
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [isChanged, setChanged] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [wallets, setWallets] = useState<Wallet[] | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  /** One conversation with a wallet at a time, however often a button is pressed. */
  const running = useRef(false);
  const lastWallet = useRef<Wallet | null>(null);
  /** The amount being checked. An answer about an earlier one is dropped. */
  const asked = useRef<{ gwei: bigint | null } | null>(null);
  const closed = useRef(false);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  /** The balance dropped a little since the list was read: back to the amount, with the new maximum. */
  const tooMuch = useCallback((e: unknown): boolean => {
    const now = e instanceof RefusedError && e.code === "too-much" ? e.extra.availableGwei : undefined;
    if (typeof now !== "string" || !/^\d+$/.test(now)) return false;
    setMax(BigInt(now));
    setText(exactEth(BigInt(now)));
    setAmountProblem(`The balance has just changed. You can take out at most ${exactEth(BigInt(now))} ETH now.`);
    setPrepared(null);
    setStep("amount");
    return true;
  }, []);

  const load = useCallback(
    async (gwei: bigint | null) => {
      const mine = { gwei };
      asked.current = mine;
      setPrepared(null);
      setChanged(false);
      setError(null);
      try {
        const p = await api.prepare(action, v.pubkey, gwei === null ? null : String(gwei));
        if (asked.current === mine) setPrepared(p);
      } catch (e) {
        if (asked.current === mine && !tooMuch(e)) setError(e);
      }
    },
    [api, action, v.pubkey, tooMuch],
  );
  const reload = () => void load(asked.current?.gwei ?? null);

  // A switch to compounding has no amount to ask for: it starts with the check.
  useEffect(() => {
    if (!withdraw) void load(null);
  }, [withdraw, load]);


  useEffect(() => {
    setSlow(false);
    if (phase === "idle") return;
    const t = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(t);
  }, [phase]);

  const search = useCallback(async () => {
    setWallets(null);
    setWallets(await findWallets());
  }, []);

  const submitAmount = () => {
    const r = parseEth(text, max);
    if ("error" in r) return setAmountProblem(amountText(r.error, max));
    setStep("check");
    void load(r.gwei);
  };

  const run = async (wallet: Wallet, chooseAccount = false) => {
    if (running.current || !v.address || !prepared || isFramed()) return;
    const held = hold(v.pubkey);
    if (!held) return;
    // Another tab, or this window before it was opened again, has just sent one.
    if (requests.underWay(v.pubkey)) return held.end();
    const reviewed = prepared;
    const amountGwei = reviewed.amountGwei === null ? null : BigInt(reviewed.amountGwei);
    running.current = true;
    lastWallet.current = wallet;
    setError(null);
    setPhase("connecting");
    try {
      await connect(wallet.provider, v.address, chooseAccount);
      await switchChain(wallet.provider, chainId);
      // Everything is checked once more with fresh data, right before the wallet opens.
      const fresh = await api.prepare(action, v.pubkey, reviewed.amountGwei);
      if (closed.current) return;
      if (changed(reviewed, fresh)) {
        setPrepared(fresh);
        setChanged(true);
        setStep("check");
        return;
      }
      verifyTx(fresh.tx, { action, pubkey: v.pubkey, amountGwei, address: v.address, chainId });
      await stillConnected(wallet.provider, v.address, chainId);
      // Closed meanwhile, or another tab was faster: the wallet is not asked.
      if (closed.current || !held.ask()) return;
      setPhase("signing");
      const hash = await send(wallet.provider, fresh.tx);
      requests.add({
        id: hash,
        hash,
        action,
        index: fresh.index,
        pubkey: v.pubkey,
        amountGwei: reviewed.amountGwei,
        address: v.address,
        before: fresh.before,
        fromBlock: fresh.fromBlock,
        nonce: null,
        sentAt: Date.now(),
        stage: "not-found",
        final: false,
        seen: null,
        payoutTime: fresh.payout?.time ?? null,
      });
      void nonceOf(wallet.provider, hash).then((n) => n !== null && requests.setNonce(hash, n));
      setSentId(hash);
      setStep("progress");
    } catch (e) {
      if (!tooMuch(e)) setError(e);
    } finally {
      held.end();
      running.current = false;
      setPhase("idle");
    }
  };

  const latest = requests.latestFor(v.pubkey);
  const sent = sentId ? requests.list.find((r) => r.id === sentId) : undefined;
  /** Sent from another tab, or from this window before it was opened again: follow that one, no second one. */
  const earlier = step !== "progress" && phase === "idle" && latest && !mayAskAgain(latest) ? latest : undefined;
  const title = step === "progress" ? (withdraw ? "Taking out ETH" : "Switching to compounding") : withdraw ? "Take out ETH" : "Switch to compounding";
  // While the wallet is asking, a stray click must not close the window.
  const close = phase === "signing" ? undefined : onClose;
  /** Another window or tab, or this one before it was closed, is still talking to a wallet. */
  const elsewhere = phase === "idle" && step !== "progress" && !earlier && signing !== "free";
  const form = !elsewhere && !earlier;

  // A new step starts at its beginning for the keyboard and a screen reader. The button that led to it is gone.
  const asking = phase === "signing";
  const firstStep = useRef(true);
  useEffect(() => {
    if (!firstStep.current) (body.current?.querySelector<HTMLElement>("input[inputmode]") ?? body.current)?.focus();
    firstStep.current = false;
  }, [step, form, asking]);

  return (
    <Modal open onClose={close} closeOnBackdrop={false} title={title} description={`Validator ${v.index}`}>
      <div ref={body} tabIndex={-1} className="flex flex-col gap-5 focus:outline-hidden">
        {elsewhere && <Elsewhere state={signing} withdraw={withdraw} onChecked={() => forget(v.pubkey)} onClose={onClose} />}

        {form && step === "amount" && (
          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitAmount();
            }}
          >
            <Input
              label="How much ETH do you want to take out?"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.0"
              value={text}
              error={amountProblem ?? undefined}
              hint={`You can take out up to ${exactEth(max)} ETH. 32 ETH stays in the validator.`}
              onChange={(e) => {
                setText(e.target.value);
                setAmountProblem(null);
              }}
            />
            <div className="flex flex-wrap justify-between gap-3">
              <Button variant="ghost" onClick={() => (setText(exactEth(max)), setAmountProblem(null))}>
                Use the maximum
              </Button>
              <Button type="submit">Continue</Button>
            </div>
          </form>
        )}

        {form && step === "check" && (
          <>
            {isChanged && prepared?.enoughForFee && (
              <Notice tone="warning" title="Something changed meanwhile" live>
                <p>The network fee or the date is different now. Please check it again. Nothing was sent.</p>
              </Notice>
            )}
            {error !== null && (
              <ErrorNotice error={error} address={v.address}>
                <Button variant="secondary" size="sm" onClick={reload}>
                  Try again
                </Button>
              </ErrorNotice>
            )}
            {!prepared && error === null && (
              <div role="status" className="flex flex-col gap-3" aria-label="Checking with Ethereum">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-full" />
              </div>
            )}
            {prepared && (withdraw ? <WithdrawCheck p={prepared} v={v} /> : <CompoundCheck p={prepared} address={v.address!} understood={understood} onUnderstood={setUnderstood} />)}
            {prepared && !prepared.enoughForFee && (
              <Notice tone="warning" title="Not enough ETH for the network fee" live>
                <p>
                  Your wallet {shortAddress(v.address!)} needs {prepared.neededWei ? `about ${costEth(BigInt(prepared.neededWei))}` : "a little"} ETH to send this. What is not used stays there. Send some ETH to it first:
                </p>
                <p>
                  <FullAddress address={v.address!} />
                </p>
                <div className="flex flex-wrap gap-2">
                  <CopyButton text={v.address!} label="Copy address" />
                  <Button variant="secondary" size="sm" onClick={reload}>
                    Check again
                  </Button>
                </div>
              </Notice>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              {withdraw && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    // An answer that is still on its way is about an amount nobody wants any more.
                    asked.current = null;
                    setPrepared(null);
                    setError(null);
                    setStep("amount");
                  }}
                >
                  Back
                </Button>
              )}
              <Button
                disabled={!prepared?.enoughForFee || (!withdraw && !understood)}
                onClick={() => {
                  setError(null);
                  setStep("wallet");
                  void search();
                }}
              >
                Continue to your wallet
              </Button>
            </div>
          </>
        )}

        {form && step === "wallet" && (
          <>
            {phase === "signing" ? (
              <Notice tone="accent" title="Confirm in your wallet" live>
                <p>
                  It shows an amount near 0 ETH. That is only the small fee of Ethereum's queue{withdraw ? ", not the ETH you take out" : ""}. It sends to an address ending in <strong className="font-mono">{withdraw ? "7002" : "7251"}</strong>, Ethereum's own
                  contract for this.
                </p>
              </Notice>
            ) : (
              <p className="text-sm text-fg">
                Use the wallet that holds <strong className="font-mono">{shortAddress(v.address!)}</strong>, the withdrawal address of this validator.
              </p>
            )}
            {phase !== "idle" && (
              <More title="My wallet shows nothing" className={slow ? "font-medium text-fg" : "text-fg-muted"}>
                <div className="flex flex-col items-start gap-2 pb-2 font-normal">
                  <p>Click the wallet's icon in your browser: the question may wait there. With a Ledger or Trezor, unlock it and open its Ethereum app.</p>
                  <p>If you close this window, reject the request in your wallet too.</p>
                  <Button variant="secondary" size="sm" onClick={onClose}>
                    Close this window
                  </Button>
                </div>
              </More>
            )}
            {error !== null && (
              <ErrorNotice error={error} address={v.address}>
                {error instanceof WalletError && error.code === "wrong-account" && lastWallet.current && (
                  <Button variant="secondary" size="sm" onClick={() => void run(lastWallet.current!, true)}>
                    Choose another account
                  </Button>
                )}
              </ErrorNotice>
            )}
            {phase === "idle" && wallets === null && <Skeleton className="h-11 w-full" />}
            {wallets && wallets.length > 0 && (
              <ul className="flex flex-col gap-2">
                {wallets.map((w) => (
                  <li key={w.id}>
                    <Button
                      variant="secondary"
                      size="lg"
                      className="w-full"
                      disabled={phase !== "idle"}
                      loading={phase !== "idle" && lastWallet.current?.id === w.id}
                      leftIcon={w.icon ? <img src={w.icon} alt="" className="h-6 w-6 rounded-sm" /> : undefined}
                      onClick={() => void run(w)}
                    >
                      {w.name}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {wallets && wallets.length === 0 && (
              <Notice tone="warning" title="No wallet found in this browser" live>
                <p>
                  <strong>On a computer:</strong> install <ExternalLink href="https://metamask.io/download/">MetaMask</ExternalLink> or <ExternalLink href="https://rabby.io/">Rabby</ExternalLink>. A Ledger or Trezor connects to it.
                </p>
                <p>
                  <strong>On a phone:</strong> open {window.location.host} in the browser inside your wallet app.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void search()}>
                    Look again
                  </Button>
                  <CopyButton text={window.location.origin} label="Copy this page's address" />
                </div>
              </Notice>
            )}
            <More title="I use a Ledger or Trezor" className="text-fg">
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-fg-muted">
                <li>Connect it to MetaMask or Rabby first. The Ledger and Trezor apps cannot send this on their own.</li>
                <li>Ledger: update its Ethereum app. Newer versions show the request in plain words. An older one asks you to turn on blind signing.</li>
                <li>Trezor: it shows the request as a long code. That is normal here.</li>
              </ul>
            </More>
            <TechDetails lines={prepared ? [`to ${prepared.tx.to}`, `data ${prepared.tx.data}`, `value ${prepared.tx.value} wei`, `gas ${prepared.tx.gas ?? "?"}`] : []} />
            {phase === "idle" && (
              <div className="flex justify-end">
                <Button variant="secondary" onClick={() => (setStep("check"), reload())}>
                  Back
                </Button>
              </div>
            )}
          </>
        )}

        {(earlier ?? (step === "progress" && sent)) && (
          <>
            <Progress
              request={(earlier ?? sent)!}
              chainId={chainId}
              onForget={() => {
                requests.remove((earlier ?? sent)!.id);
                onClose();
              }}
            />
            <div className="flex justify-end">
              <Button onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Elsewhere({ state, withdraw, onChecked, onClose }: { state: SigningState; withdraw: boolean; onChecked: () => void; onClose: () => void }) {
  return state === "busy" ? (
    <>
      <Notice tone="warning" title="Your wallet is still asking" live>
        <p>A request for this validator is waiting in your wallet. Confirm or reject it there. If nothing is waiting, reload this page.</p>
      </Notice>
      <div className="flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  ) : (
    <>
      <Notice tone="warning" title="Did you confirm the last request?" live>
        <p>This page was closed while your wallet was asking. Look at the activity in your wallet. If the request was sent, wait until it shows up on this page. {withdraw ? "Sending it again would take out ETH twice." : "Sending it again would only cost the network fee twice."}</p>
      </Notice>
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onChecked}>
          It was not sent
        </Button>
        <Button onClick={onClose}>Close</Button>
      </div>
    </>
  );
}

function fee(p: Prepared): string {
  return p.costWei === null ? "unknown" : `about ${costEth(BigInt(p.costWei))} ETH`;
}

function WithdrawCheck({ p, v }: { p: Prepared; v: Validator }) {
  const amount = BigInt(p.amountGwei!);
  return (
    <>
      <Facts
        rows={[
          ["You take out", `${exactEth(amount)} ETH`],
          ["It goes to", <FullAddress key="a" address={v.address!} />],
          ["It arrives", p.payout ? (p.payout.sure ? `around ${day(p.payout.time)}` : `not before ${day(p.payout.time)}`) : "unknown"],
          ["Network fee", fee(p)],
        ]}
      />
      <p className="text-sm text-fg-muted">
        Your validator keeps running with about {shortEth(MIN_GWEI + BigInt(p.availableGwei) - amount)} ETH. The {exactEth(amount)} ETH arrives in your wallet by itself. You cannot cancel this request once it is sent.
      </p>
    </>
  );
}

function CompoundCheck({ p, address, understood, onUnderstood }: { p: Prepared; address: string; understood: boolean; onUnderstood: (v: boolean) => void }) {
  const requeued = BigInt(p.requeuedGwei);
  return (
    <>
      <p className="text-sm text-fg">Rewards stay in the validator and earn rewards too, up to 2048 ETH. ETH above 32 can be taken out here.</p>
      <Notice tone="warning" title="Know this first">
        <ul className="flex list-disc flex-col gap-1.5 pl-4">
          <li>You cannot go back.</li>
          <li>Rewards are no longer paid to your wallet by themselves. You take them out here, and each time costs a network fee.</li>
          {requeued > 0n && <li>{exactEth(requeued)} ETH above 32 leaves the balance for a while. It waits in Ethereum's queue and then returns to the validator.</li>}
        </ul>
      </Notice>
      <Facts
        rows={[
          ["Withdrawal address", <FullAddress key="a" address={address} />],
          ["Network fee", fee(p)],
        ]}
      />
      <label className="flex cursor-pointer items-start gap-3 py-1 text-sm text-fg">
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-accent" checked={understood} onChange={(e) => onUnderstood(e.target.checked)} />
        <span>I understand that this is permanent.</span>
      </label>
    </>
  );
}
