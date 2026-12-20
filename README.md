# Pledgeway Explorer

Block explorer for the three Pledgeway network lanes. The application
is deployed at `https://ping.pledge.pfc.zone` and reads public LCD and RPC
endpoints directly; it does not cache chain state.

The Pledge edition is read-only. Its independent rehearsal lanes share a chain
ID, so a vote signature could apply to multiple lanes. Keep `sharedChainId`
enabled until every live and staged lane has a distinct on-chain ID. The
Phoenix edition still supports voting with Keplr.

## Local verification

For local builds, use Node.js 26 and Yarn 1.22.22. See the [setup instructions](installation.md).
Docker includes the build tools. To try the default edition locally, run the following commands.

```sh
docker build -t pledge-ping-pub:local .
docker run --rm -p 8080:8080 pledge-ping-pub:local
```

The health endpoint is `/healthz`.

## Editions

One codebase builds three explorers. The build picks one by `VITE_EDITION`, and
each has its own chains, wordmark and vocabulary:

| Edition | `VITE_EDITION` | Site | Chains | Image tags |
| --- | --- | --- | --- | --- |
| Pledge (the default) | `pledge` | `ping.pledge.pfc.zone` | `chains/pledge/` | `sha-<sha>`, `latest`, `vX.Y.Z` |
| Terra, Phoenix-1 | `phoenix` | `explorer.pfc.zone` | `chains/phoenix/` | `sha-<sha>-phoenix`, `phoenix`, `vX.Y.Z-phoenix` |
| Verona, Xion mainnet | `verona` | `verona.pfc.zone` | `chains/verona/` | `sha-<sha>-verona`, `verona`, `vX.Y.Z-verona` |

The image is `ghcr.io/pfc-validator/pledge-ping-pub`; the workflow builds and
pushes one for each edition. The footer shows the Git version used to build it.
The title, brandmark and links in the top bar are set in `editions/<edition>.json`.

```sh
VITE_EDITION=phoenix yarn build
docker build --build-arg VITE_EDITION=phoenix \
  --build-arg VITE_BUILD_VERSION="$(git describe --tags --match 'v[0-9]*' --always HEAD)" \
  -t phoenix-ping-pub:local .
```

## Verona

Run `VITE_EDITION=verona yarn dev` and open `/verona`. This read-only edition follows
[Verona on the Cosmos chain registry](https://github.com/cosmos/chain-registry/tree/master/xion)
for its mark, chain ID `xion-mainnet-1`, `xion` addresses and VERONA display unit
(1,000,000 `uxion`). Live chain pages use Burnt’s API and RPC independently of PFC’s reader.

The overview refreshes these same-origin services every 30 seconds. Vite expects
the local Verona ports below on loopback. The container needs DNS and network
access to the matching Services in the `pfc` namespace. Route HTTPS for
`verona.pfc.zone` to the Verona image on port 8080, including all three paths.

| Request | Vite port | Container upstream |
| --- | --- | --- |
| `POST /graphql` with JSON | 18787 | `verona-reader:8787/graphql` |
| `GET /rpc/status`, `/rpc/block`, `/rpc/block_results` | 37657 | `verona-rpc:26657` without the `/rpc` prefix |
| `GET /ibc/observations` | 18798 | `verona-reader:8798/ibc/observations` |

Block reads accept an optional positive `height`. The GraphQL range starts at the
reader’s checkpoint. IBC events cover a rolling window of monitored transfer
channels. Missing blocks and evictions can leave gaps. Verona has no Terra
`/archive/` routes. To check the local archive, run

```sh
curl -fsS http://localhost:5173/graphql -H 'Content-Type: application/json' \
  --data '{"query":"{archive{chainId firstHeight lastHeight}}"}'
```

### Read-only insights

Open `/verona/insights`. The adoption, meta-account, sponsorship and IBC reports
use Streamer’s `transactionHistory` with a fixed upper block height. They prefer
`Transaction.veronaEvents`, a JSON array of selected ABCI events. Older archives
that reject this field use the full `result` locally. No database migration or
replay is needed. Rebuild the archive API to enable the smaller responses.

Choose a rolling 24-hour, 7-day or 30-day interval ending at the archive tip.
Each read loads up to 1,000 transactions. Use **Load earlier transactions** until
the cursor is exhausted. Partial coverage stays labelled. Refresh starts a new
snapshot. Daily buckets use UTC and include only days with observed activity.

- Active addresses are transaction signers or message senders. Returning addresses
  appear on multiple UTC dates. Registrations and contract calls require success.
- A fee counts once when a fee-grant use matches the recorded payer. Totals use
  `uxion`, including committed fees on failed transactions. Registration methods
  come from creation events. Account type, fee allowances and outgoing Authz
  permissions are live REST reads, independent of the selected archive window.
- Packet totals use transfer-port events. Acknowledgement latency requires both
  events on Verona. Relayer attribution requires an indexed IBC message sender.
  Current commitments come from the eight configured transfer channels.
- Concentration uses live consensus voting power. A third of the set’s power
  can prevent a commit. A commit needs strictly more than two thirds.

## Network configuration

Network definitions live in `chains/<edition>/`, one file to a chain:
`chains/pledge/pledge-{1,2,3}.json` and `chains/phoenix/terra.json`. Pledge-3
is listed as staged until its public LCD and RPC services are live.

## Token icons

Run `node scripts/terra-logos.mjs` to refresh `src/data/terra-logos.json` from the
[Terra asset list](https://github.com/cosmos/chain-registry/blob/master/terra2/assetlist.json).
The explorer matches icons by full IBC denomination, factory denomination or
CW20 contract address. The index also includes the Axelar USDC and Stride STRD
routes on Phoenix. The browser loads only the images it displays.

## Upstream

This project is a Pledgeway-focused fork of
[ping-pub/explorer](https://github.com/ping-pub/explorer). The upstream license
and contributor history are retained.

### Archive reads

The current archives are served by pledge-rpc. The Phoenix build uses the Terra route. Its History menu switches between the current archive and the separate legacy Phoenix archive for older coverage during backfill. The selection follows links within the app and resets on reload. Changing archives resets pagination and cash-flow snapshots. Reports use only the selected history and may differ where coverage differs.

The Pledge build routes pledge-1, pledge-2 and pledge-3 separately because these rehearsals share a chain ID but have different histories. It never reads the legacy Pledge archive. If a reader is offline or still being staged, the other lanes stay available.

The Archive tab lists account roles in indexed blocks, including fee payers and contract activity. Sent and Received keep their existing live searches. The coverage indicator refreshes every minute and preserves separate ranges during backfill. Transaction and block detail pages fall back to the node when an archive read fails or misses.

The container build fixes the allowed Services, lanes and incarnations in the Nginx template. The default path serves current Phoenix or pledge-1 according to the edition. Phoenix additionally allows `/archive/legacy/`. Pledge additionally allows `/archive/pledge-2/` and `/archive/pledge-3/`. Nginx resolves each Service at request time. The browser uses same-origin GETs under `/archive/` for coverage, transaction and block lookups, paginated account history, and the archive reports below. These responses are public. The proxy omits request headers, cookies and bodies. Each replica shares 20 requests per second, a burst allowance of 20 and eight concurrent requests across clients. No database configuration belongs in the web image. A plain Vite server has no archive proxy and uses live fallback.

The treasury and account pages show monthly native transfer totals by denomination. Select a month and denomination to see counterparties, then select a counterparty to inspect its transfers. The report pins its upper block height when opened. Proposal pages show successful direct MsgVote submissions and compare votes by the same address across loaded pages. Contract detail pages group distinct direct senders by the UTC month of their first observed successful call. Look up a sender and load older records to see its first archived call and transaction.

These reports require an archive API serving `transfer-totals`, `transfers`, `contract-cohorts`, and proposal-filtered `transactions` with `expand=messages`. Older readers can continue to serve account, block, and transaction history while a report shows as unavailable.

Deploy the archive API with ordered block transaction bytes first, then the matching network policies and explorer image digests. Check both builds locally with `node --test scripts/test-archive.mjs` and `sh scripts/test-archive-proxy.sh` (Docker and curl).

Transaction detail pages require the original bytes from the archive or a
live RPC node. The explorer checks the SHA-256 digest against the requested
hash before decoding the message body and fee. Unknown message types are
shown by name. REST-only providers can still supply transaction lists, but
detail pages remain unavailable without matching bytes. Block inclusion,
execution results and timestamps still rely on the selected provider.

### Phoenix Alliance liquidity

Open `/terra/alliances?view=liquidity` in the Phoenix edition. The view reads
`tlaLiquidity` from the public Phoenix GraphQL endpoint. The endpoint must
allow browser POST requests from the explorer origin. Until that field is
available, or if its main report fails validation, the view reads the
[Alliance DAO snapshots](https://github.com/thealliancedao/tla-core/tree/main/tla-whales)
directly. The source and dates are shown on the page. Both paths use published
observations. Neither path infers unobserved history from current balances.

LP movement values the net change in staked units at the final unit price.
Reward-list additions and removals appear separately. Wallet estimates use a
separate pair of dates, may include price changes and exclude protocol fees.
Missing or mismatched holder and earnings files disable those details.
Run `node --test scripts/test-liquidity.mjs` for
the query, fallback, accounting and coverage checks.

## Deployment

Pull requests targeting master and testnet run on hosted runners. Restrict the
testnet runner group to the trusted deployment workflow and protect the
testnet branch. The testnet deploy script removes stale `test.html` from the
web root and rejects builds that include it. Other copy-based deployments
must remove that page when upgrading.

The avatar proxy allows ten requests per second per immediate peer with a
burst of 32 and up to 32 active connections across a replica. If the proxy
sits behind ingress, that peer budget may be shared by multiple visitors.

The fixed GET route `/ibc/stats` reads the PFC IBC portal's 24-hour report. The
Verona IBC tab at `/verona/ibc/connection` also offers `/ibc/stats/1h`,
`/ibc/stats/6h` and `/ibc/stats/7d`. It refreshes every minute while visible.
Route totals include packets observed by counterparties. Local event counts,
timings and relayer attribution come from the Verona reader. Use
`?view=connections` for the connections and channels lists.

The homepage
samples up to 100 archived transactions. The three RPC reads fall back to the
public Burnt RPC on upstream 502/503/504 and identify that source in
`X-Verona-Source`. No archive data is sent to the fallback.

### Shared network reports

On Phoenix and Pledge, open Staking → Voting power concentration. The report
reads the selected endpoint's consensus set at one height. Incomplete sets
and duplicate keys suppress the calculation. Verona uses the same report in
Insights. Validator images use the shared Keybase lookup and fall back to initials.

Phoenix IBC → Relay metrics reads the same fixed 24-hour relay portal report
as Verona through GET /ibc/stats. This route requires access to the
streamer-portal Service in phoenix-reader. Pledge does not expose the mainnet
report because its rehearsal lanes share the Phoenix chain ID.

### Verona GraphQL reference

Open `/verona/graphql` for live archive coverage, a block-height check, and
the searchable public query schema. Run a fixed example or copy its cURL
request for `POST https://verona.pfc.zone/graphql`. Coverage counts only
stored inclusive ranges and excludes internal gaps. The page relies on the
existing same-origin reader and is excluded from Phoenix and Pledge.
