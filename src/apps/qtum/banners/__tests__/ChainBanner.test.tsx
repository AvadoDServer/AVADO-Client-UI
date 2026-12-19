import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parseWalletStatus, type ChainRepairInfo } from "../../api/models";
import { renderPage } from "../../pages/__tests__/renderPage";
import { SEEN_KEY } from "../ChainBanner";

const region = () => screen.findByRole("region", { name: "Qtum chain" });
const done: ChainRepairInfo = { state: "done", toBlock: 4_589_999, fromBlock: 4_616_157, date: "2025-02-15", finishedAt: "2026-12-20T09:00:00Z" };

describe("The move to the real Qtum chain", () => {
  beforeEach(() => localStorage.removeItem(SEEN_KEY));

  it("says nothing on a node that never needed it", async () => {
    renderPage("/");
    await screen.findByText("Running");
    expect(screen.queryByRole("region", { name: "Qtum chain" })).not.toBeInTheDocument();
  });

  it("going back: what happens, and that there is nothing to do", async () => {
    renderPage("/", { scenario: "going-back" });
    const b = await region();
    expect(b).toHaveTextContent("goes back to block 4,589,999");
    expect(b).toHaveTextContent("You don't have to do anything. Your keys are not touched, and a copy of your wallet was saved first.");
    expect(b).not.toHaveTextContent("contact AVADO support");
  });

  it("a try that failed says that it is tried again, and when to ask for help", async () => {
    renderPage("/wallet", { walletStatus: { chainRepair: { ...done, state: "failed", finishedAt: null } } });
    expect(await region()).toHaveTextContent("tries again every 10 minutes. If this message is still here tomorrow, contact AVADO support.");
  });

  it("downloading the real chain: the balance, and the rewards that go away", async () => {
    renderPage("/", { scenario: "real-chain" });
    const b = await region();
    expect(within(b).getByTestId("banner-chain-syncing")).toHaveTextContent("Your balance is only right once the node has caught up");
    expect(b).toHaveTextContent("Rewards your node showed after 15 February 2025 were on the old chain.");
    expect(within(b).queryByRole("button")).not.toBeInTheDocument();
  });

  it("caught up: shown until the owner presses OK, then never again", async () => {
    const { unmount } = renderPage("/", { walletStatus: { chainRepair: done } });
    await screen.findByTestId("banner-chain-done");
    await userEvent.click(within(await region()).getByRole("button", { name: "OK" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Qtum chain" })).not.toBeInTheDocument());
    unmount();
    renderPage("/", { walletStatus: { chainRepair: done } });
    await screen.findByText("Running");
    expect(screen.queryByRole("region", { name: "Qtum chain" })).not.toBeInTheDocument();
  });

  it("reads the monitor's answer, also from a package that does not send it", () => {
    expect(parseWalletStatus({ state: "ready", chainRepair: { ...done, startedAt: "x" } })?.chainRepair).toEqual(done);
    expect(parseWalletStatus({ state: "ready" })?.chainRepair).toBeNull();
    expect(parseWalletStatus({ state: "ready", chainRepair: { state: "done" } })?.chainRepair).toBeNull();
  });
});
