import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../App";
import { createMockApi, MOCK_ADDRESS, mockKey } from "../../api/mock";
import { RefusedError, type ActionsApi } from "../../api/types";
import { STORAGE_KEY } from "../../lib/requests";

const HASH = `0x${"ab".repeat(32)}`;
type Answers = Partial<Record<string, () => unknown>>;
let off = () => {};

/** A wallet in the browser. Returns the methods it was asked. */
function installWallet(answers: Answers = {}) {
  const calls: Array<{ method: string; params?: unknown }> = [];
  const all: Answers = { eth_requestAccounts: () => [MOCK_ADDRESS], eth_chainId: () => "0x1", eth_sendTransaction: () => HASH, ...answers };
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
    for (const [text, says] of [["0", /more than 0/], ["1,5", /point, not a comma/], ["2", /at most 1\.42 ETH/]] as const) {
      const field = screen.getByLabelText(/How much ETH/);
      await userEvent.clear(field);
      await userEvent.type(field, text);
      await userEvent.click(await button("Continue"));
      expect(screen.getByText(says)).toBeInTheDocument();
    }
    await userEvent.click(await button("Take everything"));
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
    const w = installWallet({ eth_requestAccounts: () => [account], wallet_requestPermissions: () => ((account = MOCK_ADDRESS), []) });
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
    expect(await screen.findByText("Teku is catching up")).toBeInTheDocument();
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

  it("an ignored request says so, and the button is back", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ hash: HASH, action: "withdraw", index: "498211", pubkey: mockKey(498_211), amountGwei: "5", address: MOCK_ADDRESS, before: [], sentAt: 1, stage: "ignored", seen: null, payoutTime: null }]));
    show();
    expect(await screen.findByText("Ethereum did not accept the request")).toBeInTheDocument();
    expect(await button("Take out ETH, Validator 498211")).toBeEnabled();
    await userEvent.click(await button("Remove this note"));
    expect(screen.queryByText("Ethereum did not accept the request")).toBeNull();
  });
});
