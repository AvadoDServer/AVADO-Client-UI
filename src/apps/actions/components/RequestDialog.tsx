import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input, Modal, Skeleton } from "../../../components/ui";
import { useActionsApi } from "../api/ApiProvider";
import type { Action, Prepared, Validator } from "../api/types";
import { amountError as amountText, day, shortAddress } from "../lib/texts";
import { costEth, exactEth, parseEth } from "../lib/amount";
import { useRequests } from "../lib/RequestsProvider";
import { verifyTx } from "../lib/verifyTx";
import { connect, findWallets, send, switchChain, WalletError, type Wallet } from "../lib/wallet";
import { ErrorNotice, ExternalLink, Facts, FullAddress, Notice, TechDetails } from "./common";
import { Progress } from "./Progress";

type Step = "amount" | "check" | "wallet" | "progress";
type Phase = "idle" | "connecting" | "signing";

export interface RequestDialogProps {
  action: Action;
  validator: Validator;
  chainId: number;
  onClose: () => void;
}

/** One request from start to end: amount, check, wallet, progress. */
export function RequestDialog({ action, validator: v, chainId, onClose }: RequestDialogProps) {
  const api = useActionsApi();
  const requests = useRequests();
  const withdraw = action === "withdraw";
  const max = BigInt(v.availableGwei);

  const [step, setStep] = useState<Step>(withdraw ? "amount" : "check");
  const [text, setText] = useState("");
  const [amountProblem, setAmountProblem] = useState<string | null>(null);
  const [amount, setAmount] = useState<bigint | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [wallets, setWallets] = useState<Wallet[] | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<unknown>(null);
  const [hash, setHash] = useState<string | null>(null);
  /** One transaction at a time, however often a button is pressed. */
  const running = useRef(false);
  const lastWallet = useRef<Wallet | null>(null);

  const load = useCallback(
    async (gwei: bigint | null) => {
      setPrepared(null);
      setError(null);
      try {
        setPrepared(await api.prepare(action, v.pubkey, gwei === null ? null : String(gwei)));
      } catch (e) {
        setError(e);
      }
    },
    [api, action, v.pubkey],
  );

  // A switch to compounding has no amount to ask for: it starts with the check.
  useEffect(() => {
    if (!withdraw) void load(null);
  }, [withdraw, load]);

  const search = useCallback(async () => {
    setWallets(null);
    setWallets(await findWallets());
  }, []);

  const submitAmount = () => {
    const r = parseEth(text, max);
    if ("error" in r) return setAmountProblem(amountText(r.error, max));
    setAmount(r.gwei);
    setStep("check");
    void load(r.gwei);
  };

  const run = async (wallet: Wallet, chooseAccount = false) => {
    if (running.current || !v.address) return;
    running.current = true;
    lastWallet.current = wallet;
    setError(null);
    setPhase("connecting");
    try {
      await connect(wallet.provider, v.address, chooseAccount);
      await switchChain(wallet.provider, chainId);
      // Everything is checked once more with fresh data, right before the wallet opens.
      const fresh = await api.prepare(action, v.pubkey, amount === null ? null : String(amount));
      verifyTx(fresh.tx, { action, pubkey: v.pubkey, amountGwei: amount, address: v.address, chainId });
      setPrepared(fresh);
      setPhase("signing");
      const h = await send(wallet.provider, fresh.tx);
      requests.add({
        hash: h,
        action,
        index: fresh.index,
        pubkey: v.pubkey,
        amountGwei: amount === null ? null : String(amount),
        address: v.address,
        before: fresh.before,
        sentAt: Date.now(),
        stage: "not-found",
        seen: null,
        payoutTime: fresh.payout?.time ?? null,
      });
      setHash(h);
      setStep("progress");
    } catch (e) {
      setError(e);
    } finally {
      running.current = false;
      setPhase("idle");
    }
  };

  const sent = hash ? requests.list.find((r) => r.hash === hash) : undefined;
  const title = step === "progress" ? (withdraw ? "Taking out ETH" : "Switching to compounding") : withdraw ? "Take out ETH" : "Switch to compounding";
  // While the wallet is asking, closing would lose track of the transaction.
  const close = phase === "signing" ? undefined : onClose;

  return (
    <Modal open onClose={close} closeOnBackdrop={false} title={title} description={`Validator ${v.index}`}>
      {step === "amount" && (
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
              Take everything
            </Button>
            <Button type="submit">Continue</Button>
          </div>
        </form>
      )}

      {step === "check" && (
        <div className="flex flex-col gap-5">
          {error !== null && (
            <ErrorNotice error={error} address={v.address}>
              <Button variant="secondary" size="sm" onClick={() => void load(amount)}>
                Try again
              </Button>
            </ErrorNotice>
          )}
          {!prepared && error === null && (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Checking with Ethereum">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
            </div>
          )}
          {prepared && (withdraw ? <WithdrawCheck p={prepared} address={v.address!} /> : <CompoundCheck p={prepared} understood={understood} onUnderstood={setUnderstood} />)}
          {prepared && !prepared.enoughForFee && (
            <Notice tone="warning" title="Not enough ETH for the network fee">
              <p>
                {shortAddress(v.address!)} needs about {prepared.neededWei ? costEth(BigInt(prepared.neededWei)) : "0.001"} ETH to send this. Most of it is not used up. Send some ETH there first.
              </p>
              <div>
                <Button variant="secondary" size="sm" onClick={() => void load(amount)}>
                  Check again
                </Button>
              </div>
            </Notice>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            {withdraw && (
              <Button variant="secondary" onClick={() => (setStep("amount"), setError(null))}>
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
        </div>
      )}

      {step === "wallet" && (
        <div className="flex flex-col gap-5">
          {phase === "signing" ? (
            <Notice tone="accent" title="Confirm in your wallet" live>
              <p>It shows an amount near 0 ETH. That is only the small fee of Ethereum's queue, not your withdrawal.</p>
              <p>
                It sends to an address ending in <strong className="font-mono">{withdraw ? "7002" : "7251"}</strong>. That is Ethereum's own contract for this.
              </p>
              <details>
                <summary className="cursor-pointer font-medium">My wallet shows nothing</summary>
                <p className="mt-1">Click the wallet's icon in your browser: the question may wait there. If you close this window, reject the request in your wallet too, so that it is not sent twice.</p>
                <Button variant="secondary" size="sm" className="mt-2" onClick={onClose}>
                  Close this window
                </Button>
              </details>
            </Notice>
          ) : (
            <p className="text-sm text-fg">
              Use the wallet that holds <strong className="font-mono">{shortAddress(v.address!)}</strong>, the withdrawal address of this validator.
            </p>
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
                Install <ExternalLink href="https://metamask.io/download/">MetaMask</ExternalLink> or <ExternalLink href="https://rabby.io/">Rabby</ExternalLink>, then connect your Ledger or Trezor to it. On a phone, open this page in the browser inside your
                wallet app.
              </p>
              <div>
                <Button variant="secondary" size="sm" onClick={() => void search()}>
                  Look again
                </Button>
              </div>
            </Notice>
          )}
          <details className="text-sm text-fg-muted">
            <summary className="cursor-pointer font-medium text-fg">I use a Ledger or Trezor</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
              <li>Connect it to MetaMask or Rabby first. Ledger Wallet and Trezor Suite cannot send this on their own.</li>
              <li>Ledger: update its Ethereum app. Newer versions show the request in plain words. An older one asks you to turn on blind signing.</li>
              <li>Trezor: it shows the request as a long code. That is normal here.</li>
            </ul>
          </details>
          <TechDetails lines={prepared ? [`to ${prepared.tx.to}`, `data ${prepared.tx.data}`, `value ${prepared.tx.value} wei`, `gas ${prepared.tx.gas ?? "?"}`] : []} />
          {phase === "idle" && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => (setStep("check"), setError(null), void load(amount))}>
                Back
              </Button>
            </div>
          )}
        </div>
      )}

      {step === "progress" && sent && (
        <div className="flex flex-col gap-5">
          <Progress request={sent} chainId={chainId} />
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function fee(p: Prepared): string {
  return p.costWei === null ? "unknown" : `about ${costEth(BigInt(p.costWei))} ETH`;
}

function WithdrawCheck({ p, address }: { p: Prepared; address: string }) {
  return (
    <>
      <Facts
        rows={[
          ["You take out", `${exactEth(BigInt(p.amountGwei!))} ETH`],
          ["It goes to", <FullAddress key="a" address={address} />],
          ["It arrives", p.payout ? (p.payout.sure ? `around ${day(p.payout.time)}` : `not before ${day(p.payout.time)}`) : "unknown"],
          ["Network fee", fee(p)],
        ]}
      />
      <p className="text-sm text-fg-muted">Your validator keeps running with {exactEth(BigInt(p.balanceGwei) - BigInt(p.amountGwei!))} ETH. Ethereum pays it out by itself. You cannot stop it once it is sent.</p>
    </>
  );
}

function CompoundCheck({ p, understood, onUnderstood }: { p: Prepared; understood: boolean; onUnderstood: (v: boolean) => void }) {
  const requeued = BigInt(p.requeuedGwei);
  return (
    <>
      <p className="text-sm text-fg">Rewards stay in the validator and earn rewards too, up to 2048 ETH. You can take out anything above 32 ETH here whenever you like.</p>
      <Notice tone="warning" title="Know this first">
        <ul className="flex list-disc flex-col gap-1.5 pl-4">
          <li>You cannot go back.</li>
          <li>Rewards are no longer paid to your wallet by themselves. You take them out here, and each time costs a network fee.</li>
          {requeued > 0n && <li>{exactEth(requeued)} ETH above 32 leaves the balance for a while. It waits in Ethereum's queue and then returns to the validator.</li>}
        </ul>
      </Notice>
      <Facts rows={[["Network fee", fee(p)]]} />
      <label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-accent" checked={understood} onChange={(e) => onUnderstood(e.target.checked)} />
        <span>I understand that this is permanent.</span>
      </label>
    </>
  );
}
