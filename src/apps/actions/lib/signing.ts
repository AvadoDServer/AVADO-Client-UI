/**
 * One question in the wallet per validator, across all tabs of this browser.
 *
 * Two requests that are both confirmed take out ETH twice. So a tab holds the validator from the
 * moment it talks to the wallet until the wallet has answered, also when its window was closed
 * meanwhile. When the page itself was closed while the wallet was asking, nobody knows the answer:
 * then the owner has to look in the wallet first ("left").
 */
import { useEffect, useState } from "react";

const KEY = "avado.actions.signing";
const BEAT_MS = 4_000;
/** A hidden tab may only run once a minute. */
const ALIVE_MS = 90_000;

interface Entry {
  id: string;
  /** Last sign of life of the tab that holds it; 0 when its page was closed. */
  beat: number;
  /** The wallet was asked to send. Before that nothing can have been sent. */
  asked: boolean;
}
type Entries = Record<string, Entry>;

/** Also kept here, for a browser without storage, or with a full one. */
let memory: Entries = {};
let stored = true;
/** The windows of this tab: "storage" events only reach the other tabs. */
const watchers = new Set<() => void>();

function read(): Entries {
  if (!stored) return memory;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Entries) : {};
  } catch {
    return memory;
  }
}

function change(pubkey: string, entry: Entry | null): void {
  const all = { ...read() };
  if (entry) all[pubkey] = entry;
  else delete all[pubkey];
  memory = all;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    stored = true;
  } catch {
    stored = false;
    /* private window: this tab still knows */
  }
  for (const look of watchers) look();
}

export type SigningState = "free" | "busy" | "left";

export function signingState(pubkey: string, now = Date.now()): SigningState {
  const e = read()[pubkey];
  if (!e) return "free";
  if (now - e.beat < ALIVE_MS) return "busy";
  return e.asked ? "left" : "free";
}

export interface Hold {
  /** The wallet is about to be asked. False when another tab took over: do not ask. */
  ask: () => boolean;
  end: () => void;
}

/** Takes the validator for this tab, or null when it is taken. */
export function hold(pubkey: string): Hold | null {
  if (signingState(pubkey) !== "free") return null;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const mine = () => read()[pubkey]?.id === id;
  let asked = false;
  const beat = (at = Date.now()) => change(pubkey, { id, beat: at, asked });
  beat();
  const timer = setInterval(() => mine() && beat(), BEAT_MS);
  const closed = () => mine() && beat(0);
  window.addEventListener("pagehide", closed);
  return {
    ask() {
      if (!mine()) return false;
      asked = true;
      beat();
      return true;
    },
    end() {
      clearInterval(timer);
      window.removeEventListener("pagehide", closed);
      if (mine()) change(pubkey, null);
    },
  };
}

/** The owner looked in the wallet: nothing is waiting there and nothing was sent. */
export const forget = (pubkey: string): void => change(pubkey, null);

export function useSigningState(pubkey: string): SigningState {
  const [state, setState] = useState(() => signingState(pubkey));
  useEffect(() => {
    const look = () => setState(signingState(pubkey));
    look();
    const timer = setInterval(look, 1_000);
    window.addEventListener("storage", look);
    watchers.add(look);
    return () => {
      clearInterval(timer);
      watchers.delete(look);
      window.removeEventListener("storage", look);
    };
  }, [pubkey]);
  return state;
}
