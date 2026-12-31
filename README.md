# AVADO Client UI

One web UI for every AVADO consensus-client package (Nimbus first, then Teku,
Prysm and Lighthouse). It looks and behaves like the AVADO Admin: the same
tokens, Sen and Public Sans, light/dark/match-computer themes, and Simple and
Advanced modes.

## Develop

Yarn 1 only (never npm), Node 24 LTS (22.22.2 or newer works too; Node 20
is too old for Vite 8, Vitest 5 and React Router 8). Package builds use
`node:24.22.2-bookworm-slim`, which ships Yarn 1.22.22.

```sh
yarn install --frozen-lockfile
VITE_MOCK=1 yarn dev   # in-memory mock API: validators, settings, logs
yarn test              # Vitest + Testing Library
yarn lint              # tsc --noEmit + eslint, 0 errors, 0 warnings
yarn build             # static SPA in dist/, works from any path
```

With `VITE_MOCK=1` every adapter comes from `src/api/mock.ts`: five
validators (0x01, 0x02, 0x00 credentials, one queued for activation, one the
beacon node does not know yet), Nimbus-schema settings, a running
supervisord, installed packages and log lines. In the mock, an import password
of `wrong` (or empty) gives an error result.

`VITE_MOCK=1 VITE_MOCK_LIDO=1 yarn dev` adds three Lido CSM validators
(`src/api/mockLido.ts`): one set up right, one whose block rewards go to the
owner's default address (the Lido page and the Validators page warn about
it), and one Lido has not deposited yet.

## Lido CSM

On mainnet and Hoodi the consensus-client app has a Lido CSM page (`/lido`,
`src/pages/lido/`, addresses and checks in `src/lib/lido.ts`). It only uses
calls the app already makes: the keymanager's per-key fee recipient, the
beacon node's validator state, the client's settings, and the MEV-Boost
package's `RELAYS` from the DAPPMANAGER's `listPackages`. It never reads
keystores, passwords or wallets.

- A validator is a Lido validator when its withdrawal credentials (0x01 or
  0x02) point at Lido's Withdrawal Vault, or, before Lido deposits for it,
  when a deposit data file with those credentials lists its key.
- Lido validators must send block rewards to Lido's Execution Layer Rewards
  Vault. The page, a warning on the Validators page and the fee recipient
  dialog say so; "Send them to Lido" sets it per key through the keymanager.
  Adding a Lido deposit data file next to the keystores on Add validators does
  the same right after the import.
- MEV-Boost relays are checked against a copy of Lido's on-chain MEV-Boost
  Relay Allowed List (`LIDO_RELAYS_CHECKED` is the day it was read). Mainnet
  only: AVADO's MEV-Boost package runs on mainnet.
- Everything else (bond, rewards, key upload, exit requests) stays in Lido's
  own CSM app and Lido's CSM Sentinel bot, which the page links to.

When Lido changes its relay list or vault addresses, update `src/lib/lido.ts`
(addresses from docs.lido.fi/deployed-contracts, checked against the Lido
Locator's `elRewardsVault()` and `withdrawalVault()`; relays from the list
contract's `get_relays()`) and its tests.

## Apps

The repo builds four apps on the same design system:

| App | Entry | Build | Output |
| --- | --- | --- | --- |
| Client UI (Nimbus, Teku, Prysm, Lighthouse) | `index.html` → `src/main.tsx` | `yarn build` | `dist/` |
| Rocket Pool | `src/apps/rocketpool/index.html` → `main.tsx` | `yarn build:rocketpool` | `dist-rocketpool/` |
| Qtum Staking | `src/apps/qtum/index.html` → `main.tsx` | `yarn build:qtum` | `dist-qtum/` |
| Validator Actions | `src/apps/actions/index.html` → `main.tsx` | `yarn build:actions` | `dist-actions/` |

`VITE_MOCK=1 yarn dev:rocketpool` runs the Rocket Pool app on its in-memory
adapters (`src/apps/rocketpool/api/mock.ts`) with a demo node from
`src/apps/rocketpool/api/fixtures.ts`: add `?scenario=minipool`, `mixed`
(the default), `fresh` (no wallet), `wallet-found` (no wallet where the app
looks, but two copies found elsewhere on the AVADO), `unregistered` (wallet, not registered),
`new-node` (registered, no validators), `keys-attention` (every key-check
state), `daemon-failed`, `exits` (a minipool ready to close, megapool
validators exiting, a debt, a refund, credit and unstaking RPL) or
`minipool-refund` (two minipools holding a refund: one paid out with its
rewards, one on an older contract claimed with Claim refund) to the
address, e.g. `http://localhost:5173/?scenario=fresh#/setup`. In `fresh`,
creating or restoring a wallet leads on to `unregistered`, and registering
that leads on to `new-node`, so the whole setup wizard can be walked through.
In `wallet-found`, "Use this wallet" leads on to `minipool` (the backup with
validator keys) or `unregistered` (the old folder). Its own Vite and Tailwind
configs (`vite.rocketpool.config.ts`, `tailwind.rocketpool.config.ts`) keep
it out of the client build: `tailwind.config.ts` skips `src/apps/**`, so
`dist/` is the same with or without it. All apps use the shared shell
(`src/components/shell/ShellFrame.tsx`: sidebar, top bar, drawer, banners)
with their own identity and pages.

The Qtum Staking app is the Qtum package's page (`qtum.my.ava.do`). It talks
to the package's monitor (`/monitor/*`) and to the Qtum node's JSON-RPC
through the package's nginx (`/rpc`, same origin only; nginx adds the RPC
password). Home shows the wallet, whether it stakes (and why not) and the
rewards; Wallet has the addresses, unlocking a wallet with a password for
staking, the backup download and restore; Settings the delegation fee and
minimum and a node restart; Advanced (Advanced mode) private keys, key
import, the node log and the Qtum Web Wallet link. The wallet banners
(upgrade, rebuild, restore, fresh backup) keep the old wizard's wording.
`VITE_MOCK=1 yarn dev:qtum` runs it on its in-memory package
(`src/apps/qtum/api/mock.ts`, scenarios in `src/apps/qtum/api/fixtures.ts`):
add `?scenario=staking` (the default), `fresh` (the node starting),
`syncing`, `locked` (a wallet with a password; the demo password is
`demo password`), `upgrade-failed`, `needs-password`, `rebuilding`,
`rebuilt`, `restoring` or `backup-required` to the address, e.g.
`http://localhost:5173/?scenario=upgrade-failed#/`. Wallet tasks started in
the demo (retry, rebuild, restore, key import, restart) finish by themselves
after 4 seconds. Like the Rocket Pool app it has its own Vite and Tailwind
configs (`vite.qtum.config.ts`, `tailwind.qtum.config.ts`), so `dist/` is the
same with or without it.

The Validator Actions app is the page of the Validator Actions package
(`validator-actions.my.ava.do`): take ETH out of a compounding validator
(EIP-7002) or switch a validator to compounding (EIP-7251). The package's
backend prepares the transaction; the page checks it once more with code of
its own (`src/apps/actions/lib/verifyTx.ts`) and hands it to the owner's
browser wallet (EIP-6963 / EIP-1193, no wallet library). An amount of 0 would
exit the validator, so it is refused in every layer. Inside the Admin the
buttons open the page in its own tab, because wallets are not reliable in a
page inside another page. `VITE_MOCK=1 yarn dev:actions` runs it on a demo box
(`src/apps/actions/api/mock.ts`): `?scenario=mixed` (the default), `new`,
`empty` or `syncing`.

## Runtime config

The SPA reads `/client-config.json`, served next to `index.html` at the web
root of the package host (the build uses an absolute `base: "/"`, so deep
links like `/settings/` load too). Each
client package's Dockerfile writes it at image build time:

```json
{
  "client": "nimbus",
  "network": "mainnet",
  "packageName": "nimbus.avado.dnp.dappnode.eth",
  "apiUrl": "http://nimbus.my.ava.do:9999",
  "backend": "deno",
  "features": { "batchImport": true, "backup": false, "zeroSync": false }
}
```

- `client`: `nimbus` | `teku` | `prysm` | `lighthouse`
- `network`: `mainnet` | `holesky` | `prater` | `gnosis` | `hoodi`
- `backend`: `deno` (Nimbus, Lighthouse) or `monitor` (Teku, Prysm)

Every field is optional except `client` and `network`. Missing ones come
from `client` and `network` via the package prefix: `<client>` on mainnet,
`<client>-<network>` elsewhere, and always `prysm-beacon-chain-<network>`
for Prysm (mainnet included). `packageName = <prefix>.avado.dnp.dappnode.eth`,
`apiUrl = http://<prefix>.my.ava.do:9999`. If the file is missing, the UI
guesses from the hostname (`teku-holesky.my.ava.do`), then falls back to
Nimbus on mainnet.

`useClientConfigStatus()` returns `{config, source, problems}`: `source` is
`file`, `hostname` or `default`, and `problems` lists every missing file,
unknown client or network and invalid field. The shell shows a "wrong
configuration" banner when `problems` is not empty. `useClientConfig()`
returns just the config.

### http and https

The same build works on `http://<package>.my.ava.do` and
`https://<package>.my.ava.do` (`src/config/pageAddress.ts`). On http nothing
changes: the page calls `apiUrl` and `ws://wamp.my.ava.do:8080/ws` directly.
On https a browser refuses both, so the page calls its own address instead,
and the package's https server must forward:

- `/api/` to the package backend (port 9999), with the `/api` cut off
- `/ws` to the box's WAMP router

The router takes any connection without an `Origin`, and whoever reaches it
controls the box. So the https server must refuse every request to `/api/`
and `/ws` that names another `Origin` or `Host` than its own address.

`public/client-config.json` is a dev sample; the build removes it from
`dist/` so a package can't ship it by accident.

## Use in a client package

In the client Dockerfile, a builder stage clones this repo at a pinned tag
(`ARG CLIENT_UI_VERSION`), runs `yarn install --frozen-lockfile && yarn
build`, and copies `dist/` into the directory the package's static server
serves (`/usr/local/wizard`), then writes `client-config.json` there.
Serve `index.html` with `Cache-Control: no-cache`; assets are content-hashed.

## Layout

- `src/theme.css`: design tokens copied from the Admin (keep in sync by hand).
  `src/theme/__tests__/contrast.test.ts` checks AA contrast in both themes.
- `src/components/ui/`: the UI kit ported from the Admin (Button, Card,
  StatusPill, Badge, Modal, ConfirmDialog, Input/Select, Tabs, Table,
  Spinner, Skeleton, `cn`). Tokens only, no raw hex.
- `src/theme/ThemeProvider.tsx` (`avado.theme` in localStorage) and
  `src/settings/ModeProvider.tsx` (`avado.mode`, default simple).
- `src/config/`: `loadClientConfig()`, `loadClientConfigResult()`, `ClientConfigProvider`,
  `useClientConfig()`, `useClientConfigStatus()`.
- `src/api/types.ts`: adapter interfaces; `src/api/ApiProvider.tsx`:
  `ApiProvider` and `useApi()`; `src/api/mock.ts`: in-memory adapters.

## Licence

AVADO's own code in this repository is licensed under the [GNU General Public License v3.0](LICENSE). Programs and files from other projects that are used or packaged here keep their own licences.
