import type { PreparedTx } from "../../api/types";
import { connect, findWallets, nonceOf, send, stillConnected, switchChain, type Provider, WalletError } from "../wallet";

const ADDRESS = "0x71c7656ec7ab88b098defb751b7401b5f6d8976f";
const HASH = `0x${"AB".repeat(32)}`;
const provider = (answers: Record<string, unknown>): Provider & { request: ReturnType<typeof vi.fn> } => ({
  request: vi.fn(async ({ method }: { method: string }) => {
    const a = answers[method];
    const v = typeof a === "function" ? (a as () => unknown)() : a;
    if (v instanceof Error || (v && typeof v === "object" && "code" in v)) throw v;
    return v;
  }),
});
const code = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof WalletError ? e.code : `other: ${e}`));

describe("findWallets", () => {
  afterEach(() => delete (window as { ethereum?: unknown }).ethereum);
  const announce = (info: object, p: unknown = { request: async () => null }) => {
    const f = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info, provider: p } }));
    window.addEventListener("eip6963:requestProvider", f);
    return () => window.removeEventListener("eip6963:requestProvider", f);
  };

  it("lists each wallet once, by name, and takes only pictures that are in the message itself", async () => {
    const off = [
      announce({ uuid: "1", name: "Rabby", rdns: "io.rabby", icon: "data:image/svg+xml,x" }),
      announce({ uuid: "2", name: "MetaMask", rdns: "io.metamask", icon: "https://evil.example/x.png" }),
      announce({ uuid: "3", name: "MetaMask", rdns: "io.metamask", icon: "" }),
      announce({ uuid: "4", name: "Broken" }, {}),
    ];
    const found = await findWallets(5);
    off.forEach((f) => f());
    expect(found.map((w) => [w.name, w.icon])).toEqual([["MetaMask", null], ["Rabby", "data:image/svg+xml,x"]]);
  });

  it("falls back to an older wallet, and finds none in a plain browser", async () => {
    expect(await findWallets(5)).toEqual([]);
    (window as { ethereum?: unknown }).ethereum = { request: async () => null };
    expect((await findWallets(5)).map((w) => w.name)).toEqual(["Browser wallet"]);
  });

  it("finds Frame next to a wallet that announces itself", async () => {
    (window as { ethereum?: unknown }).ethereum = { request: async () => null, isFrame: true };
    const off = announce({ uuid: "1", name: "Rabby", rdns: "io.rabby" });
    expect((await findWallets(5)).map((w) => w.name)).toEqual(["Frame", "Rabby"]);
    off();
  });
});

describe("connect", () => {
  it("wants the withdrawal address, whatever the capitals", async () => {
    expect(await code(connect(provider({ eth_requestAccounts: [ADDRESS.toUpperCase().replace("0X", "0x")] }), ADDRESS))).toBe("ok");
    expect(await code(connect(provider({ eth_requestAccounts: [`0x${"11".repeat(20)}`] }), ADDRESS))).toBe("wrong-account");
    expect(await code(connect(provider({ eth_requestAccounts: [] }), ADDRESS))).toBe("wrong-account");
  });
  it("opens the account picker when asked", async () => {
    const p = provider({ wallet_requestPermissions: [], eth_requestAccounts: [ADDRESS] });
    await connect(p, ADDRESS, true);
    expect(p.request.mock.calls.map((c) => c[0].method)).toEqual(["wallet_requestPermissions", "eth_requestAccounts"]);
  });
  it("goes on without an account picker, but not after a cancel there", async () => {
    expect(await code(connect(provider({ wallet_requestPermissions: { code: -32601, message: "no such method" }, eth_requestAccounts: [ADDRESS] }), ADDRESS, true))).toBe("ok");
    expect(await code(connect(provider({ wallet_requestPermissions: { code: 4001, message: "" }, eth_requestAccounts: [ADDRESS] }), ADDRESS, true))).toBe("rejected");
  });
  it("tells a cancel from a waiting question", async () => {
    expect(await code(connect(provider({ eth_requestAccounts: { code: 4001, message: "x" } }), ADDRESS))).toBe("rejected");
    expect(await code(connect(provider({ eth_requestAccounts: { code: -32002, message: "x" } }), ADDRESS))).toBe("pending");
  });
});

describe("switchChain", () => {
  it("switches, and checks that the wallet really did", async () => {
    let chain = "0x5";
    const p = provider({ eth_chainId: () => chain, wallet_switchEthereumChain: () => ((chain = "0x01"), null) });
    expect(await code(switchChain(p, 1))).toBe("ok");
    expect(await code(switchChain(provider({ eth_chainId: "0x5", wallet_switchEthereumChain: null }), 1))).toBe("wrong-network");
    expect(await code(switchChain(provider({ eth_chainId: "0x5", wallet_switchEthereumChain: { code: 4001, message: "" } }), 1))).toBe("rejected");
  });
});

it("stillConnected: the same account and network, without a question to the owner", async () => {
  const p = provider({ eth_accounts: [ADDRESS], eth_chainId: "0x1" });
  expect(await code(stillConnected(p, ADDRESS, 1))).toBe("ok");
  expect(p.request.mock.calls.map((c) => c[0].method)).toEqual(["eth_accounts", "eth_chainId"]);
  expect(await code(stillConnected(provider({ eth_accounts: [ADDRESS], eth_chainId: 1 }), ADDRESS, 1))).toBe("ok");
  expect(await code(stillConnected(provider({ eth_accounts: [], eth_chainId: "0x1" }), ADDRESS, 1))).toBe("wrong-account");
  expect(await code(stillConnected(provider({ eth_accounts: [ADDRESS], eth_chainId: "0x5" }), ADDRESS, 1))).toBe("wrong-network");
  expect(await code(stillConnected(provider({ eth_accounts: [ADDRESS], eth_chainId: null }), ADDRESS, 1))).toBe("wrong-network");
});

it("nonceOf: the number of the transaction, or null", async () => {
  expect(await nonceOf(provider({ eth_getTransactionByHash: { nonce: "0x1f" } }), HASH)).toBe(31);
  for (const answer of [null, {}, { nonce: "x" }, { code: -32601, message: "no" }]) expect(await nonceOf(provider({ eth_getTransactionByHash: answer }), HASH)).toBeNull();
});

describe("send", () => {
  const tx: PreparedTx = { chainId: 1, from: ADDRESS, to: "0xaa", data: "0xbb", value: "357", gas: "200000" };
  it("passes on exactly the checked fields and returns the hash", async () => {
    const p = provider({ eth_sendTransaction: HASH });
    expect(await send(p, tx)).toBe(HASH.toLowerCase());
    expect(p.request).toHaveBeenCalledWith({ method: "eth_sendTransaction", params: [{ from: ADDRESS, to: "0xaa", data: "0xbb", value: "0x165", chainId: "0x1", gas: "0x30d40" }] });
  });
  it.each([
    [{ code: -32603, message: "Ledger device: locked device (0x5515)" }, "locked"],
    [{ code: -32603, message: "Please enable Blind signing in the Ethereum app" }, "blind-signing"],
    [{ code: -32000, message: "MetaMask Tx Signature: User denied transaction signature." }, "rejected"],
  ])("knows what a hardware wallet says: %j", async (e, says) => expect(await code(send(provider({ eth_sendTransaction: e }), tx))).toBe(says));
  it("does not take anything else for a hash", async () => {
    expect(await code(send(provider({ eth_sendTransaction: null }), tx))).toBe("no-hash");
    expect(await code(send(provider({ eth_sendTransaction: { code: -32603, message: "boom", data: { originalError: { code: 4001 } } } }), tx))).toBe("rejected");
    expect(await code(send(provider({ eth_sendTransaction: { code: -32603, message: "boom" } }), tx))).toBe("failed");
  });
});
