/**
 * The node missed a hard fork, followed a chain nobody else uses, and the
 * package is taking it back to the real one. Nothing to do for the owner, but
 * the balance changes and it takes hours, so every page says what is going on.
 */
import { useState } from "react";
import { Button } from "../../../components/ui";
import { Notice } from "../components/common";
import { formatCount } from "../lib/format";
import { useAppStatus } from "../status/AppStatus";

/** Remembers (in this browser) which finished repair the owner has read about. */
export const SEEN_KEY = "qtum-chain-repair-seen";

const readSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};

/** "2025-02-15" → "15 February 2025" */
function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function ChainBanner() {
  const { walletStatus, node } = useAppStatus();
  const [seen, setSeen] = useState(readSeen);
  const repair = walletStatus?.chainRepair;
  if (!repair) return null;

  const rewards = repair.date
    ? `Rewards your node showed after ${formatDay(repair.date)} were on the old chain. They do not exist on the real one, so your balance can be a little lower than before.`
    : "Rewards your node showed on the old chain do not exist on the real one, so your balance can be a little lower than before.";

  let banner;
  if (repair.state === "running" || repair.state === "failed") {
    banner = (
      <Notice tone="warning" testId="banner-chain-running" title="Your Qtum node is moving to the real Qtum chain">
        <p>
          It missed an upgrade of the Qtum network and followed an old chain that nobody uses any more. Your AVADO is fixing this by itself: the node first goes
          back to block {formatCount(repair.toBlock)}, then it downloads the real chain. This can take several hours.
        </p>
        <p>You don&apos;t have to do anything. Your keys are not touched, and a copy of your wallet was saved first. Staking starts again by itself.</p>
        {repair.state === "failed" && <p>The last try did not work. Your AVADO tries again every 10 minutes. If this message is still here tomorrow, contact AVADO support.</p>}
      </Notice>
    );
  } else if (repair.state === "done" && (!node || node.syncing)) {
    banner = (
      <Notice tone="accent" testId="banner-chain-syncing" title="Your Qtum node is downloading the real Qtum chain">
        <p>
          It had followed an old chain that nobody uses any more, and your AVADO has fixed that. Your balance is only right once the node has caught up, which
          can take several hours. Staking then starts again by itself.
        </p>
        <p>{rewards}</p>
      </Notice>
    );
  } else if (repair.state === "done" && repair.finishedAt !== seen) {
    const dismiss = () => {
      setSeen(repair.finishedAt);
      try {
        localStorage.setItem(SEEN_KEY, repair.finishedAt ?? "");
      } catch {
        // private window: the message comes back next time
      }
    };
    banner = (
      <Notice tone="success" testId="banner-chain-done" title="Your Qtum node is back on the real Qtum chain">
        <p>{rewards}</p>
        <div>
          <Button variant="secondary" size="sm" onClick={dismiss}>
            OK
          </Button>
        </div>
      </Notice>
    );
  }
  if (!banner) return null;
  return (
    <section aria-label="Qtum chain" className="mb-6">
      {banner}
    </section>
  );
}
