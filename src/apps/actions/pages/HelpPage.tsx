import type { ReactNode } from "react";
import { Card } from "../../../components/ui";
import { ExternalLink } from "../components/common";

function Question({ q, children }: { q: string; children: ReactNode }) {
  return (
    <Card as="section" className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-fg">{q}</h2>
      <div className="flex max-w-prose flex-col gap-2 text-sm text-fg-muted">{children}</div>
    </Card>
  );
}

export default function HelpPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="mb-2 font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">Help</h1>
      <Question q="What is a compounding validator?">
        <p>A regular validator pays its rewards to your wallet every few days. A compounding validator keeps them and earns rewards on them too, up to 2048 ETH.</p>
        <p>Only a compounding validator can pay out an amount you choose.</p>
      </Question>
      <Question q="When does the ETH arrive?">
        <p>After a little more than a day at the earliest. When many validators leave, it can take days or weeks. You see the date before you confirm.</p>
      </Question>
      <Question q="Does my validator stop?">
        <p>No. It keeps running, and 32 ETH always stays in it. This app never sends a request to stop a validator.</p>
      </Question>
      <Question q="Which wallet do I need?">
        <p>The one that holds the withdrawal address of the validator, in MetaMask, Rabby or another browser wallet. For a Ledger or Trezor, connect it to MetaMask or Rabby first.</p>
      </Question>
      <Question q="Is it safe?">
        <p>The app never asks for a secret phrase or a private key, and it cannot send anything on its own. You confirm every request in your wallet, and the ETH can only go to the withdrawal address.</p>
        <p>
          Do not type your secret phrase on any website. Ethereum offers the same requests on its <ExternalLink href="https://launchpad.ethereum.org/">Launchpad</ExternalLink>.
        </p>
      </Question>
      <Question q="My validator belongs to Rocket Pool, Lido or a Safe">
        <p>Its withdrawal address is a smart contract, so this app cannot make the request. Use the service it belongs to.</p>
      </Question>
    </div>
  );
}
