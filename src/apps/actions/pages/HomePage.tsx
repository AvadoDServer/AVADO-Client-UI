import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Card, Input, Skeleton } from "../../../components/ui";
import type { Action, Validator } from "../api/types";
import { RequestDialog } from "../components/RequestDialog";
import { ValidatorCard } from "../components/ValidatorCard";
import { ErrorNotice, Notice } from "../components/common";
import { useBox } from "../lib/BoxProvider";
import { parseValidatorId } from "../lib/extra";
import { actionPath, isFramed, ownTabBase } from "../lib/place";
import { boxProblems, catchingUp, isReady } from "../lib/problems";
import { mayAskAgain, type SentRequest } from "../lib/requests";
import { useRequests } from "../lib/RequestsProvider";

/** The order on the page: what can be done first, then the rest. */
function rank(v: Validator): number {
  if (v.addressKind === "contract") return 3;
  if (v.withdraw.ok) return 0;
  if (v.compound.ok) return 1;
  return v.status === null || v.status.startsWith("withdrawal") || v.status.startsWith("exited") ? 4 : 2;
}

/** `/?do=withdraw&validator=0x…`: the button was pressed inside the Admin, this is the tab it opened. */
function takeWanted(): { action: Action; pubkey: string } | null {
  const q = new URLSearchParams(window.location.search);
  const action = q.get("do");
  const pubkey = q.get("validator") ?? "";
  return (action === "withdraw" || action === "compound") && /^0x[0-9a-f]{96}$/.test(pubkey) ? { action, pubkey } : null;
}

const mayStart = (r: SentRequest | undefined): boolean => r === undefined || mayAskAgain(r);

export default function HomePage() {
  const box = useBox();
  const requests = useRequests();
  const [open, setOpen] = useState<{ action: Action; validator: Validator } | null>(null);
  const wanted = useRef(takeWanted());
  const ready = isReady(box.status);
  const validators = [...(box.list?.validators ?? [])].sort((a, b) => rank(a) - rank(b) || Number(a.index ?? Infinity) - Number(b.index ?? Infinity));

  useEffect(() => {
    const w = wanted.current;
    // Signing happens in a tab of its own only, never in a page inside another page.
    if (!w || !ready || !box.list || isFramed()) return;
    // Not on the way to https: the page is about to load again there.
    if (ownTabBase(box.status?.https ?? false) !== window.location.origin) return;
    // Added by hand in the Admin: this tab has a list of its own and does not know it yet.
    if (!box.list.validators.some((x) => x.pubkey === w.pubkey) && !box.extra.includes(w.pubkey)) return box.addExtra(w.pubkey);
    if (box.extra.includes(w.pubkey) && !box.list.validators.some((x) => x.pubkey === w.pubkey)) return;
    wanted.current = null;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    const v = box.list.validators.find((x) => x.pubkey === w.pubkey);
    if (v && v[w.action].ok && v.addressKind !== "contract" && mayStart(requests.latestFor(v.pubkey))) setOpen({ action: w.action, validator: v });
  }, [ready, box, requests]);

  const failedClients = (box.list?.clients ?? []).filter((c) => c.state !== "ok");
  const waiting = catchingUp(box.status);
  const blocked = boxProblems(box.status).length > 0 || waiting !== null;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">Your validators</h1>
        <p className="mt-1 max-w-prose text-fg-muted">Take out ETH above 32 while your validator keeps running. This works with compounding validators.</p>
      </div>

      {waiting && (
        <Card>
          <h2 className="text-base font-semibold text-fg">{waiting} is catching up with Ethereum</h2>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">There is nothing to do but wait. This page updates by itself.</p>
        </Card>
      )}
      {!box.status && box.statusError !== undefined && box.list && (
        <ErrorNotice error={box.statusError}>
          <Button variant="secondary" size="sm" onClick={box.refresh}>
            Try again
          </Button>
        </ErrorNotice>
      )}
      {!box.list && box.loading && !blocked && (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your validators">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      )}
      {!box.list && !box.loading && !blocked && box.listError !== undefined && (
        <ErrorNotice error={box.listError}>
          <Button variant="secondary" size="sm" onClick={box.refresh}>
            Try again
          </Button>
        </ErrorNotice>
      )}

      {failedClients.map((c) => (
        <Notice key={c.name} tone="warning" title={`The validators in ${c.name} are not shown`}>
          <p>{c.state === "stopped" ? `${c.name} is stopped.` : `${c.name} did not answer.`} You can still add a validator by its number below.</p>
        </Notice>
      ))}

      {box.list && validators.length === 0 && (
        <Card>
          <h2 className="text-base font-semibold text-fg">No validators found on this AVADO</h2>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">Add one by its number below. You need the wallet of its withdrawal address, not its keys.</p>
        </Card>
      )}

      {validators.length > 0 && (
        <div className="flex flex-col gap-4">
          {validators.map((v) => {
            const latest = requests.latestFor(v.pubkey);
            const added = box.extra.find((id) => id === v.index || id === v.pubkey);
            return (
              <ValidatorCard
                key={v.pubkey}
                validator={v}
                chainId={box.status?.chainId ?? 1}
                open={latest && latest.stage !== "accepted" && latest.stage !== "paid" ? latest : undefined}
                ready={ready}
                hrefFor={isFramed() ? (action, x) => `${ownTabBase(box.status?.https ?? false)}${actionPath(action, x.pubkey)}` : undefined}
                onStart={(action, x) => setOpen({ action, validator: x })}
                onForget={requests.remove}
                onRemove={v.keyIn.length === 0 && added ? () => box.removeExtra(added) : undefined}
              />
            );
          })}
        </div>
      )}

      {box.list && <AddValidator validators={validators} onAdd={box.addExtra} startOpen={validators.length === 0} />}

      {open && (
        <RequestDialog
          key={`${open.action}:${open.validator.pubkey}`}
          action={open.action}
          validator={open.validator}
          chainId={box.status?.chainId ?? 1}
          onClose={() => {
            setOpen(null);
            box.refresh();
          }}
        />
      )}
    </div>
  );
}

function AddValidator({ validators, onAdd, startOpen }: { validators: Validator[]; onAdd: (id: string) => void; startOpen: boolean }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [added, setAdded] = useState<string | null>(null);
  const [open, setOpen] = useState(startOpen);
  const isIt = (id: string) => (v: Validator) => v.index === id || v.pubkey === id;
  const there = added === null ? undefined : validators.find(isIt(added));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = parseValidatorId(text);
    if (id === null) return setError("Type a validator number, for example 498211, or its full public key.");
    if (validators.some(isIt(id))) return setError("This validator is already in the list above.");
    onAdd(id);
    setAdded(id);
    setText("");
  };
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="text-sm">
      <summary className="cursor-pointer py-2.5 font-medium text-fg-muted">A validator is missing?</summary>
      <form onSubmit={submit} noValidate className="mt-1 flex max-w-md flex-col gap-3">
        <Input
          label="Validator number or public key"
          hint="You find the number on beaconcha.in."
          autoComplete="off"
          value={text}
          error={error}
          onChange={(e) => {
            setText(e.target.value);
            setError(undefined);
          }}
        />
        <Button type="submit" variant="secondary" className="self-start">
          Add
        </Button>
        <p role="status" className="text-fg">
          {added === null ? "" : !there ? "Looking for it…" : there.status === null ? "Ethereum does not know this validator. Check the number or the public key." : `Validator ${there.index} is in the list above now.`}
        </p>
      </form>
    </details>
  );
}
