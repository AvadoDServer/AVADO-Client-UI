import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useActionsApi } from "../api/ApiProvider";
import { isOver, loadRequests, nextLook, saveRequests, type SentRequest } from "./requests";

export interface Requests {
  list: SentRequest[];
  add: (r: SentRequest) => void;
  remove: (hash: string) => void;
  /** The request that keeps this validator busy: sent, but not taken by the beacon chain yet. */
  openFor: (pubkey: string) => SentRequest | undefined;
}

const Context = createContext<Requests | null>(null);
const TICK_MS = 2_000;

/** Follows every request sent from this browser until it is over. `onChange` runs when one moves on. */
export function RequestsProvider({ children, onChange }: { children: ReactNode; onChange?: () => void }) {
  const api = useActionsApi();
  const [list, setList] = useState<SentRequest[]>(loadRequests);
  const listRef = useRef(list);
  const due = useRef(new Map<string, number>());
  const busy = useRef(new Set<string>());
  const changed = useRef(onChange);
  changed.current = onChange;

  const update = useCallback((f: (l: SentRequest[]) => SentRequest[]) => {
    listRef.current = f(listRef.current);
    saveRequests(listRef.current);
    setList(listRef.current);
  }, []);

  const add = useCallback((r: SentRequest) => update((l) => [r, ...l.filter((x) => x.hash !== r.hash)]), [update]);
  const remove = useCallback((hash: string) => update((l) => l.filter((x) => x.hash !== hash)), [update]);

  useEffect(() => {
    let stopped = false;
    const look = async (r: SentRequest) => {
      if (busy.current.has(r.hash)) return;
      busy.current.add(r.hash);
      let stage = r.stage;
      try {
        const f = await api.follow({ hash: r.hash, action: r.action, pubkey: r.pubkey, amountGwei: r.amountGwei, before: r.before, seen: r.seen });
        if (stopped) return;
        stage = f.stage;
        const seen = f.entry ? `${f.entry.epoch}:${f.entry.amountGwei}` : r.seen;
        const payoutTime = f.entry?.time ?? r.payoutTime;
        if (stage !== r.stage || seen !== r.seen) {
          update((l) => l.map((x) => (x.hash === r.hash ? { ...x, stage, seen, payoutTime } : x)));
          changed.current?.();
        }
      } catch {
        /* the box is busy or restarting: look again later */
      } finally {
        busy.current.delete(r.hash);
        due.current.set(r.hash, Date.now() + (nextLook({ action: r.action, stage }) ?? Number.POSITIVE_INFINITY));
      }
    };
    const tick = () => {
      for (const r of listRef.current) if (nextLook(r) !== null && (due.current.get(r.hash) ?? 0) <= Date.now()) void look(r);
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [api, update]);

  const value = useMemo<Requests>(
    () => ({ list, add, remove, openFor: (pubkey) => list.find((r) => r.pubkey === pubkey && !isOver(r.stage) && r.stage !== "accepted") }),
    [list, add, remove],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRequests(): Requests {
  const c = useContext(Context);
  if (!c) throw new Error("useRequests() must be used inside <RequestsProvider>");
  return c;
}
