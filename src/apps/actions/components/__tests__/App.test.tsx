import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../App";
import { createMockApi, MOCK_ADDRESS, mockKey, mockValidator } from "../../api/mock";
import { RefusedError, type ActionsApi } from "../../api/types";
import { STORAGE_KEY } from "../../lib/requests";
import { hold } from "../../lib/signing";

const HASH = `0x${"ab".repeat(32)}`;
type Answers = Partial<Record<string, () => unknown>>;
let off = () => {};

/** A wallet in the browser. Returns the methods it was asked. */
function installWallet(answers: Answers = {}) {
  const calls: Array<{ method: string; params?: unknown }> = [];
  const all: Answers = { eth_requestAccounts: () => [MOCK_ADDRESS], eth_accounts: () => [MOCK_ADDRESS], eth_chainId: () => "0x1", eth_sendTransaction: () => HASH, ...answers };
  const provider = {
    request: async (r: { method: string; params?: unknown }) => {
      calls.push(r);
      return all[r.method]?.();
    },
  };
  const f = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "1", name: "TestWallet", rdns: "test", icon: "" }, provider } }));
  window.addEventListener("eip6963:requestProvider", f);
  off = () => window.removeEventListener("eip6963:requestProvider", f);
  return { calls, sent: () => calls.filter((c) => c.method === "eth_sendTransaction") };
}

const show = (over: Partial<ActionsApi> = {}, scenario = "mixed") => {
  const api = { ...createMockApi(scenario, 0), ...over };
  render(<App api={api} />);
  return api;
};
const button = (name: RegExp | string) => screen.findByRole("button", { name });
const dialog = () => screen.getByRole("dialog");

async function toWallet(amount = "1.2") {
  await userEvent.click(await button("Take out ETH, Validator 498211"));
  await userEvent.type(screen.getByLabelText(/How much ETH/), amount);
  await userEvent.click(await button("Continue"));
  await userEvent.click(await button("Continue to your wallet"));
}

afterEach(() => {
  off();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Validator Actions", () => {
  it("takes out an amount: the wallet gets exactly what was chosen, and the page follows it", async () => {
    const w = installWallet();
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
    expect(w.sent()).toHaveLength(1);
    const [tx] = w.sent()[0].params as [{ data: string; value: string }];
    expect(tx.data).toBe(`${mockKey(498_211)}${(1_200_000_000).toString(16).padStart(16, "0")}`);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)[0]).toMatchObject({ hash: HASH, amountGwei: "1200000000", index: "498211" });
    // Under way: no second button for this validator.
    await userEvent.click(within(dialog()).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(screen.queryByRole("button", { name: "Take out ETH, Validator 498211" })).toBeNull();
    expect(await button("Take out ETH, Validator 530077")).toBeEnabled();
  });

  it("asks for an amount within the limit", async () => {
    show();
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    for (const [text, says] of [["0", /more than 0/], ["1,2,3", /without a comma/], ["2", /at most 1\.42 ETH/], ["1,5", /at most 1\.42 ETH/]] as const) {
      const field = screen.getByLabelText(/How much ETH/);
      await userEvent.clear(field);
      await userEvent.type(field, text);
      await userEvent.click(await button("Continue"));
      expect(screen.getByText(says)).toBeInTheDocument();
    }
    await userEvent.click(await button("Use the maximum"));
    expect(screen.getByLabelText(/How much ETH/)).toHaveValue("1.42");
  });

  it("never opens the wallet when the backend answers with another transaction", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    show({
      prepare: async (...a) => {
        const p = await mock.prepare(...a);
        return { ...p, tx: { ...p.tx, data: `${mockKey(498_211)}${"0".repeat(16)}` } };
      },
    });
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText("Stopped for your safety")).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
  });

  it("checks again right before signing: a validator that changed meanwhile stops it", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    let n = 0;
    show({
      prepare: async (...a) => {
        if (++n > 1) throw new RefusedError("exiting");
        return mock.prepare(...a);
      },
    });
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText(/is leaving, or has left/, { selector: "[role=alert] *" })).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
  });

  it("a second click while the wallet is asking sends nothing, and the window stays open", async () => {
    let answer: (v: unknown) => void = () => {};
    const w = installWallet({ eth_sendTransaction: () => new Promise((r) => (answer = r)) });
    show();
    await toWallet();
    const b = await button("TestWallet");
    await userEvent.dblClick(b);
    expect(await screen.findByText("Confirm in your wallet")).toBeInTheDocument();
    await userEvent.click(b);
    await userEvent.keyboard("{Escape}");
    expect(dialog()).toBeInTheDocument();
    expect(w.sent()).toHaveLength(1);
    await act(async () => answer(HASH));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
  });

  it("a request confirmed after the window was closed is still followed", async () => {
    let answer: (v: unknown) => void = () => {};
    installWallet({ eth_sendTransaction: () => new Promise((r) => (answer = r)) });
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    await userEvent.click(await screen.findByText("My wallet shows nothing"));
    await userEvent.click(await button("Close this window"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer(HASH));
    expect(await screen.findByText(/Sent from your wallet/)).toBeInTheDocument();
  });

  it("another account, then the right one", async () => {
    let account = `0x${"11".repeat(20)}`;
    const w = installWallet({ eth_requestAccounts: () => [account], eth_accounts: () => [account], wallet_requestPermissions: () => ((account = MOCK_ADDRESS), []) });
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText("Wrong account")).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
    await userEvent.click(await button("Choose another account"));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
  });

  it("switching to compounding needs the tick, and sends the same key twice", async () => {
    const w = installWallet();
    show();
    await userEvent.click(await button("Switch to compounding, Validator 512340"));
    expect(await screen.findByText("You cannot go back.")).toBeInTheDocument();
    expect(await button("Continue to your wallet")).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(await button("Continue to your wallet"));
    await userEvent.click(await button("TestWallet"));
    await waitFor(() => expect(w.sent()).toHaveLength(1));
    const [tx] = w.sent()[0].params as [{ data: string }];
    expect(tx.data).toBe(`${mockKey(512_340)}${mockKey(512_340).slice(2)}`);
  });

  it("says when the wallet cannot pay the network fee", async () => {
    const mock = createMockApi("mixed", 0);
    show({ prepare: async (...a) => ({ ...(await mock.prepare(...a)), enoughForFee: false }) });
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    await userEvent.type(screen.getByLabelText(/How much ETH/), "1");
    await userEvent.click(await button("Continue"));
    expect(await screen.findByText("Not enough ETH for the network fee")).toBeInTheDocument();
    expect(await button("Continue to your wallet")).toBeDisabled();
  });

  it("no wallet in the browser: says what to install", async () => {
    show();
    await toWallet();
    expect(await screen.findByText("No wallet found in this browser")).toBeInTheDocument();
  });

  it("offers nothing on a validator that belongs to a contract, is leaving or is unknown", async () => {
    show();
    await button("Take out ETH, Validator 498211");
    for (const name of ["Validator 1100001", "Validator 300123", "New validator", "Validator 1204559", "Validator 1204560"]) {
      const card = screen.getByRole("region", { name });
      expect(within(card).queryAllByRole("button")).toEqual([]);
    }
  });

  it("a client that is catching up blocks everything, with one clear reason", async () => {
    show({}, "syncing");
    expect(await screen.findByText("Teku is catching up with Ethereum")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /Take out/ })).toBeNull();
  });

  it("opens the action from the address once, in its own tab", async () => {
    window.history.replaceState(null, "", `/?do=withdraw&validator=${mockKey(498_211)}`);
    show();
    expect(await screen.findByLabelText(/How much ETH/)).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("does not open an action that is not possible", async () => {
    window.history.replaceState(null, "", `/?do=withdraw&validator=${mockKey(300_123)}`);
    show();
    await button("Take out ETH, Validator 498211");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("adds a validator by number and removes it again", async () => {
    show({}, "empty");
    expect(await screen.findByText("No validators found on this AVADO")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Validator number or public key"), "77");
    await userEvent.click(await button("Add"));
    expect(await button("Take out ETH, Validator 77")).toBeInTheDocument();
    await userEvent.click(await button("Remove Validator 77 from this page"));
    expect(await screen.findByText("No validators found on this AVADO")).toBeInTheDocument();
  });

  it("an ignored request says so; the button is back once the owner removes the note", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: HASH, fromBlock: 1, nonce: 1, final: true, hash: HASH, action: "withdraw", index: "498211", pubkey: mockKey(498_211), amountGwei: "5", address: MOCK_ADDRESS, before: [], sentAt: 1, stage: "ignored", seen: null, payoutTime: null }]));
    show();
    expect(await screen.findByText("Ethereum did not accept the request")).toBeInTheDocument();
    await button("Take out ETH, Validator 530077");
    expect(screen.queryByRole("button", { name: "Take out ETH, Validator 498211" })).toBeNull();
    await userEvent.click(await button("Remove this note"));
    expect(screen.queryByText("Ethereum did not accept the request")).toBeNull();
    expect(await button("Take out ETH, Validator 498211")).toBeEnabled();
  });

  // Two answers of the backend that cross each other must never mix the amounts.
  it("Back while the check is running, then another amount: only the new amount is shown and signed", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    let first: () => void = () => {};
    let n = 0;
    show({
      prepare: async (...a) => {
        if (++n === 1) await new Promise<void>((r) => (first = r));
        return mock.prepare(...a);
      },
    });
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    await userEvent.type(screen.getByLabelText(/How much ETH/), "1.4");
    await userEvent.click(await button("Continue"));
    await userEvent.click(await button("Back"));
    const field = screen.getByLabelText(/How much ETH/);
    await userEvent.clear(field);
    await userEvent.type(field, "0.1");
    await userEvent.click(await button("Continue"));
    await act(async () => first());
    expect(await within(dialog()).findByText("0.1 ETH")).toBeInTheDocument();
    expect(within(dialog()).queryByText("1.4 ETH")).toBeNull();
    await userEvent.click(await button("Continue to your wallet"));
    await userEvent.click(await button("TestWallet"));
    await waitFor(() => expect(w.sent()).toHaveLength(1));
    const [tx] = w.sent()[0].params as [{ data: string }];
    expect(tx.data.slice(98)).toBe((100_000_000).toString(16).padStart(16, "0"));
  });

  it("closed during the last check: the wallet is not asked, and a second try sends once", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    let late: () => void = () => {};
    let n = 0;
    show({
      prepare: async (...a) => {
        if (++n === 2) await new Promise<void>((r) => (late = r));
        return mock.prepare(...a);
      },
    });
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => late());
    expect(w.sent()).toHaveLength(0);
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
    expect(w.sent()).toHaveLength(1);
  });

  it("closed while the wallet is asking: no second request until it has answered", async () => {
    let reject: (e: unknown) => void = () => {};
    const w = installWallet({ eth_sendTransaction: () => new Promise((_, r) => (reject = r)) });
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    await userEvent.click(await screen.findByText("My wallet shows nothing"));
    await userEvent.click(await button("Close this window"));
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    expect(await screen.findByText("Your wallet is still asking")).toBeInTheDocument();
    expect(screen.queryByLabelText(/How much ETH/)).toBeNull();
    await act(async () => reject({ code: 4001, message: "" }));
    expect(await screen.findByLabelText(/How much ETH/)).toBeInTheDocument();
    expect(w.sent()).toHaveLength(1);
  });

  it("another tab is asking the wallet for this validator: this one waits", async () => {
    const h = hold(mockKey(498_211))!;
    show();
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    expect(screen.getByText("Your wallet is still asking")).toBeInTheDocument();
    act(() => h.end());
    expect(await screen.findByLabelText(/How much ETH/)).toBeInTheDocument();
  });

  it("the page was closed while the wallet was asking: the owner looks in the wallet first", async () => {
    const h = hold(mockKey(498_211))!;
    h.ask();
    window.dispatchEvent(new Event("pagehide"));
    show();
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    expect(screen.getByText("Did you confirm the last request?")).toBeInTheDocument();
    await userEvent.click(await button("It was not sent"));
    expect(await screen.findByLabelText(/How much ETH/)).toBeInTheDocument();
    h.end();
  });

  it("a much higher fee right before signing goes back to the check", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    let n = 0;
    show({ prepare: async (...a) => ({ ...(await mock.prepare(...a)), ...(++n === 2 && { costWei: "9000000000000000" }) }) });
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText("Something changed meanwhile")).toBeInTheDocument();
    expect(within(dialog()).getByText("about 0.009 ETH")).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
  });

  it("the account was changed in the wallet at the last moment: nothing is sent", async () => {
    const w = installWallet({ eth_accounts: () => [`0x${"11".repeat(20)}`] });
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText("Wrong account")).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
  });

  it("rejected in the wallet: says so at once, and it can be tried again", async () => {
    installWallet({ eth_sendTransaction: () => Promise.reject({ code: 4001, message: "" }) });
    show();
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText("Cancelled")).toBeInTheDocument();
    expect(screen.queryByText("Your wallet is still asking")).toBeNull();
    expect(await button("TestWallet")).toBeEnabled();
  });

  it("opens the action for a validator that was added by hand in the Admin", async () => {
    const key = mockKey(77);
    window.history.replaceState(null, "", `/?do=withdraw&validator=${key}`);
    const mock = createMockApi("mixed", 0);
    show({
      validators: async (extra) => {
        const l = await mock.validators([]);
        return { ...l, validators: [...l.validators, ...(extra.includes(key) ? [mockValidator(77, { keyIn: [] })] : [])] };
      },
    });
    expect(await screen.findByLabelText(/How much ETH/)).toBeInTheDocument();
    expect(within(dialog()).getByText("Validator 77")).toBeInTheDocument();
  });

  // The request is sent but in no block yet, so the backend cannot know it either.
  it("confirmed after the dialog was opened again: it follows that request, no second one", async () => {
    let answer: (v: unknown) => void = () => {};
    const w = installWallet({ eth_sendTransaction: () => new Promise((r) => (answer = r)) });
    const mock = createMockApi("mixed", 0);
    show({ follow: async () => ({ stage: "waiting", nonce: 5 }), prepare: mock.prepare });
    await toWallet();
    await userEvent.click(await button("TestWallet"));
    await userEvent.click(await screen.findByText("My wallet shows nothing"));
    await userEvent.click(await button("Close this window"));
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    await act(async () => answer(HASH));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/How much ETH/)).toBeNull();
    expect(w.sent()).toHaveLength(1);
  });

  it("another tab sent one while this dialog was at the wallet step: nothing is sent", async () => {
    const w = installWallet();
    show({ follow: async () => ({ stage: "waiting", nonce: 5 }) });
    await toWallet();
    const b = await button("TestWallet");
    // Written by the other tab; the "storage" event has not arrived here yet.
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: HASH, fromBlock: 1, nonce: null, final: false, hash: HASH, action: "withdraw", index: "498211", pubkey: mockKey(498_211), amountGwei: "5", address: MOCK_ADDRESS, before: [], sentAt: Date.now(), stage: "not-found", seen: null, payoutTime: null }]));
    await userEvent.click(b);
    expect(w.calls).toHaveLength(0);
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY })));
    expect(await within(dialog()).findByText(/Sent from your wallet/)).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
  });

  it("a browser that stores nothing: the request stays on the page and holds the button back", async () => {
    const blocked = () => {
      throw new DOMException("denied", "SecurityError");
    };
    const spies = [vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked), vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked)];
    try {
      const w = installWallet();
      let n = 0;
      show({ follow: async () => (++n === 1 ? { stage: "waiting", nonce: 5 } : { stage: "processing", block: 1, nonce: 5 }) });
      await toWallet();
      await userEvent.click(await button("TestWallet"));
      await within(dialog()).findByText(/Sent from your wallet/);
      await waitFor(() => expect(n).toBeGreaterThan(0), { timeout: 4_000 });
      await userEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(screen.getByText(/Sent from your wallet/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Take out ETH, Validator 498211" })).toBeNull();
      expect(w.sent()).toHaveLength(1);
    } finally {
      spies.forEach((x) => x.mockRestore());
    }
  });

  it("accepted, but the list is older: no button and the request stays, until the card shows it", async () => {
    const time = Date.now() + 9 * 86_400_000;
    const request = { id: HASH, fromBlock: 1, nonce: 1, final: true, hash: HASH, action: "withdraw", index: "498211", pubkey: mockKey(498_211), amountGwei: "1000000000", address: MOCK_ADDRESS, before: [], sentAt: 1, stage: "accepted", seen: "2000:1000000000", payoutTime: time };
    localStorage.setItem(STORAGE_KEY, JSON.stringify([request]));
    const mock = createMockApi("mixed", 0);
    const pending: Array<{ amountGwei: string; epoch: number; time: number }> = [];
    show({
      follow: async () => ({ stage: "accepted", final: true, entry: { epoch: 2000, amountGwei: "1000000000", time } }),
      validators: async (x) => {
        const l = await mock.validators(x);
        return { ...l, validators: l.validators.map((v) => (v.index === "498211" ? { ...v, pendingWithdrawals: [...pending] } : v)) };
      },
    });
    const card = await screen.findByRole("region", { name: "Validator 498211" });
    expect(within(card).getByText("Accepted by Ethereum")).toBeInTheDocument();
    expect(within(card).queryByRole("button")).toBeNull();
    pending.push({ amountGwei: "1000000000", epoch: 2000, time });
    // Any refresh, here after another dialog.
    await userEvent.click(await button("Take out ETH, Validator 530077"));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Close dialog" }));
    expect(await within(card).findByRole("button", { name: "Take out ETH, Validator 498211" })).toBeInTheDocument();
    expect(within(card).queryByText("Accepted by Ethereum")).toBeNull();
    expect(within(card).getByText(/on its way to/)).toBeInTheDocument();
  });

  it("the balance dropped since the list was read: offers the new maximum, not a dead end", async () => {
    const w = installWallet();
    const mock = createMockApi("mixed", 0);
    let available = "1419999000";
    show({
      prepare: async (action, pubkey, amount) => {
        if (BigInt(amount!) > BigInt(available)) throw new RefusedError("too-much", { availableGwei: available });
        return mock.prepare(action, pubkey, amount);
      },
    });
    await userEvent.click(await button("Take out ETH, Validator 498211"));
    await userEvent.click(await button("Use the maximum"));
    await userEvent.click(await button("Continue"));
    expect(await screen.findByText(/The balance has just changed\. You can take out at most 1\.419999 ETH now\./)).toBeInTheDocument();
    expect(screen.getByLabelText(/How much ETH/)).toHaveValue("1.419999");
    await userEvent.click(await button("Continue"));
    await userEvent.click(await button("Continue to your wallet"));
    // And once more, right before the wallet opens.
    available = "1419998000";
    await userEvent.click(await button("TestWallet"));
    expect(await screen.findByText(/at most 1\.419998 ETH now/)).toBeInTheDocument();
    expect(w.sent()).toHaveLength(0);
    await userEvent.click(await button("Continue"));
    await userEvent.click(await button("Continue to your wallet"));
    await userEvent.click(await button("TestWallet"));
    await waitFor(() => expect(w.sent()).toHaveLength(1));
  });
});
