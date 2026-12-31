/**
 * The owner's own browser wallet, through the standard interfaces only: EIP-6963 to find the
 * installed wallets, EIP-1193 to talk to one. No wallet library and no outside service.
 */
import type { PreparedTx } from "../api/types";

export interface Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
}

export interface Wallet {
  id: string;
  name: string;
  /** A data: picture from the wallet itself, or null. */
  icon: string | null;
  provider: Provider;
}

interface Announce extends Event {
  detail?: { info?: { uuid?: unknown; name?: unknown; icon?: unknown; rdns?: unknown }; provider?: Provider };
}

/** The wallets in this browser. Waits a moment: wallets announce themselves when asked. */
export function findWallets(waitMs = 400, win: Window = window): Promise<Wallet[]> {
  return new Promise((resolve) => {
    const found = new Map<string, Wallet>();
    const onAnnounce = (e: Event) => {
      const { info, provider } = (e as Announce).detail ?? {};
      if (!provider || typeof provider.request !== "function" || typeof info?.name !== "string") return;
      const id = typeof info.rdns === "string" && info.rdns ? info.rdns : typeof info.uuid === "string" ? info.uuid : info.name;
      const icon = typeof info.icon === "string" && /^data:image\//.test(info.icon) ? info.icon : null;
      found.set(id, { id, name: info.name.slice(0, 40), icon, provider });
    };
    win.addEventListener("eip6963:announceProvider", onAnnounce);
    win.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      win.removeEventListener("eip6963:announceProvider", onAnnounce);
      // Older wallets do not announce themselves. Frame is one of them, also next to others.
      const old = (win as { ethereum?: Provider & { isFrame?: boolean } }).ethereum;
      if (old && typeof old.request === "function") {
        if (old.isFrame && ![...found.values()].some((w) => w.name === "Frame")) found.set("frame", { id: "frame", name: "Frame", icon: null, provider: old });
        else if (found.size === 0) found.set("injected", { id: "injected", name: "Browser wallet", icon: null, provider: old });
      }
      resolve([...found.values()].sort((a, b) => a.name.localeCompare(b.name)));
    }, waitMs);
  });
}

export type WalletProblem = "rejected" | "pending" | "wrong-account" | "wrong-network" | "locked" | "blind-signing" | "no-hash" | "failed";

export class WalletError extends Error {
  constructor(
    readonly code: WalletProblem,
    readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "WalletError";
  }
}

function toWalletError(e: unknown): WalletError {
  if (e instanceof WalletError) return e;
  const err = e as { code?: unknown; message?: unknown; data?: { originalError?: { code?: unknown } }; cause?: { code?: unknown } } | null;
  const code = err?.data?.originalError?.code ?? err?.cause?.code ?? err?.code;
  const message = typeof err?.message === "string" ? err.message.slice(0, 300) : undefined;
  if (code === 4001 || code === "ACTION_REJECTED" || /user (rejected|denied|declined|cancel)|(denied|cancelled|rejected) by (the )?user|popup closed|0x6985/i.test(message ?? "")) return new WalletError("rejected");
  if (code === -32002) return new WalletError("pending");
  if (/blind signing|contract data|0x6a80/i.test(message ?? "")) return new WalletError("blind-signing", message);
  if (/0x5515|0x6511|0x6b0c|locked device|device is locked|open the ethereum app/i.test(message ?? "")) return new WalletError("locked", message);
  return new WalletError("failed", message);
}

async function ask(p: Provider, method: string, params?: unknown): Promise<unknown> {
  try {
    return await p.request(params === undefined ? { method } : { method, params });
  } catch (e) {
    throw toWalletError(e);
  }
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((a): a is string => typeof a === "string") : []);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Connects, and makes sure the wallet offers the withdrawal address. `choose` opens the wallet's account picker first. */
export async function connect(p: Provider, address: string, choose = false): Promise<void> {
  if (choose) {
    // Not every wallet has an account picker for pages. Then the owner switches in the wallet itself.
    await ask(p, "wallet_requestPermissions", [{ eth_accounts: {} }]).catch((e: unknown) => {
      if (e instanceof WalletError && (e.code === "rejected" || e.code === "pending")) throw e;
    });
  }
  const accounts = list(await ask(p, "eth_requestAccounts"));
  if (!accounts.some((a) => same(a, address))) throw new WalletError("wrong-account", accounts[0]);
}

const toHex = (n: bigint) => `0x${n.toString(16)}`;

/** The wallet's network. Most say "0x1", some 1 or "1". */
async function chainOf(p: Provider): Promise<string | null> {
  const id = await ask(p, "eth_chainId");
  try {
    return toHex(BigInt(id as string));
  } catch {
    return null;
  }
}

export async function switchChain(p: Provider, chainId: number): Promise<void> {
  const want = toHex(BigInt(chainId));
  if ((await chainOf(p)) === want) return;
  try {
    await ask(p, "wallet_switchEthereumChain", [{ chainId: want }]);
  } catch (e) {
    if (e instanceof WalletError && (e.code === "rejected" || e.code === "pending")) throw e;
    throw new WalletError("wrong-network");
  }
  // Some phone wallets say yes a moment before they have switched.
  for (let i = 0; i < 4; i++) {
    if ((await chainOf(p)) === want) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new WalletError("wrong-network");
}

/** Right before sending: still the same account and network? Asks the owner nothing. */
export async function stillConnected(p: Provider, address: string, chainId: number): Promise<void> {
  const accounts = list(await ask(p, "eth_accounts"));
  if (!accounts.some((a) => same(a, address))) throw new WalletError("wrong-account", accounts[0]);
  if ((await chainOf(p)) !== toHex(BigInt(chainId))) throw new WalletError("wrong-network");
}

/** The transaction's number in the wallet, to find it again when it is sped up there. Null when the wallet does not say. */
export async function nonceOf(p: Provider, hash: string): Promise<number | null> {
  try {
    const tx = (await p.request({ method: "eth_getTransactionByHash", params: [hash] })) as { nonce?: unknown } | null;
    const n = Number(BigInt(tx?.nonce as string));
    return Number.isSafeInteger(n) ? n : null;
  } catch {
    return null;
  }
}

/** Hands the transaction to the wallet, which shows it to the owner. Returns its hash. */
export async function send(p: Provider, tx: PreparedTx): Promise<string> {
  const hash = await ask(p, "eth_sendTransaction", [
    {
      from: tx.from,
      to: tx.to,
      data: tx.data,
      value: toHex(BigInt(tx.value)),
      chainId: toHex(BigInt(tx.chainId)),
      ...(tx.gas === null ? {} : { gas: toHex(BigInt(tx.gas)) }),
    },
  ]);
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new WalletError("no-hash");
  return hash.toLowerCase();
}
