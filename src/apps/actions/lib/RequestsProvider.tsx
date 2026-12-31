import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useActionsApi } from "../api/ApiProvider";
import { loadRequests, mayAskAgain, nextLook, saveRequests, STORAGE_KEY, type SentRequest } from "./requests";

export interface Requests {
  list: SentRequest[];
  add: (r: SentRequest) => void;
  remove: (id: string) => void;
  /** The transaction's number in the wallet. */
  setNonce: (id: string, nonce: number) => void;
  /** The newest request for this validator. */
  latestFor: (pubkey: string) => SentRequest | undefined;
  /** Whether a request for this validator is still under way, also one another tab sent a moment ago. */
  underWay: (pubkey: string) => boolean;
}

const Context = createContext<Requests | null>(null);
const TICK_MS = 2_000;

/** Follows every request sent from this browser until it is over. `onChange` runs when one moves on. */
export function RequestsProvider({ children, onChange }: { children: ReactNode; onChange?: () => void }) {
  const api = useActionsApi();
  const [list, setList] = useState<SentRequest[]>(loadRequests);
  const listRef = useRef(list);
  /** The ones that were in the storage at the last look: gone from there means removed in another tab. */
  const fromStorage = useRef(new Set(list.map((r) => r.id)));
  const due = useRef(new Map<string, number>());
  const busy = useRef(new Set<string>());
  const changed = useRef(onChange);
  changed.current = onChange;

  const update = useCallback((f: (l: SentRequest[]) => SentRequest[]) => {
    // Another tab may have added one: start from what is stored. Without storage from what this tab knows.
    const stored = loadRequests();
    const known = [...stored, ...listRef.current.filter((r) => !stored.some((s) => s.id === r.id) && !fromStorage.current.has(r.id))];
    listRef.current = f(known);
    saveRequests(listRef.current);
    // What really is in there: a browser that keeps nothing must not look like another tab that removed it.
    fromStorage.current = new Set(loadRequests().map((r) => r.id));
    setList(listRef.current);
  }, []);

  const underWay = useCallback((pubkey: string) => [...loadRequests(), ...listRef.current].some((r) => r.pubkey === pubkey && !mayAskAgain(r)), []);
  const add = useCallback((r: SentRequest) => update((l) => [r, ...l.filter((x) => x.id !== r.id)]), [update]);
  const remove = useCallback((id: string) => update((l) => l.filter((x) => x.id !== id)), [update]);

  const setNonce = useCallback((id: string, nonce: number) => update((l) => l.map((x) => (x.id === id ? { ...x, nonce } : x))), [update]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      listRef.current = loadRequests();
      fromStorage.current = new Set(listRef.current.map((r) => r.id));
      setList(listRef.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    let stopped = false;
    const look = async (r: SentRequest) => {
      if (busy.current.has(r.id)) return;
      busy.current.add(r.id);
      let next: Pick<SentRequest, "action" | "stage" | "final"> = r;
      try {
        const f = await api.follow({ hash: r.hash, action: r.action, pubkey: r.pubkey, amountGwei: r.amountGwei, before: r.before, seen: r.seen, fromBlock: r.fromBlock, nonce: r.nonce });
        if (stopped) return;
        const now: SentRequest = {
          ...r,
          hash: f.hash ?? r.hash,
          stage: f.stage,
          final: f.final ?? false,
          nonce: f.nonce ?? r.nonce,
          seen: f.entry ? `${f.entry.epoch}:${f.entry.amountGwei}` : r.seen,
          payoutTime: f.entry?.time ?? r.payoutTime,
        };
        next = now;
        if ((Object.keys(now) as Array<keyof SentRequest>).some((k) => now[k] !== r[k])) {
          update((l) => l.map((x) => (x.id === r.id ? { ...now, nonce: now.nonce ?? x.nonce } : x)));
          if (now.stage !== r.stage) changed.current?.();
        }
      } catch {
        /* the box is busy or restarting: look again later */
      } finally {
        busy.current.delete(r.id);
        due.current.set(r.id, Date.now() + (nextLook(next) ?? Number.POSITIVE_INFINITY));
      }
    };
    const tick = () => {
      for (const r of listRef.current) if (nextLook(r) !== null && (due.current.get(r.id) ?? 0) <= Date.now()) void look(r);
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [api, update]);

  const value = useMemo<Requests>(
    () => ({ list, add, remove, setNonce, underWay, latestFor: (pubkey) => list.find((r) => r.pubkey === pubkey) }),
    [list, add, remove, setNonce, underWay],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRequests(): Requests {
  const c = useContext(Context);
  if (!c) throw new Error("useRequests() must be used inside <RequestsProvider>");
  return c;
}
