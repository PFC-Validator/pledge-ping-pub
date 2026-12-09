# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: node operators, validators and the PFC team who run the three Pledge lanes, alongside delegators who already know Cosmos terms (staking, unbonding, voting power). They open the explorer to check that a lane is healthy, read what it is doing, and act on their own stake.

Secondary audiences were not confirmed.

## Product Purpose

Pledge Explorer is the block explorer for Pledge, PFC's evolution of Terra's Phoenix network.

Pledgeway, in the pledgeway workspace README, is "a Terra-based chain platform for funding buyer-approved receivables with stablecoins and reconciling collected proceeds". The three Pledge lanes are its upgrade comparison networks:

- v1 keeps the seven-validator network as the control.
- v2 rehearses the scheduled core upgrade, with the v2.22 feature set, IBC rate limiting and the native xLUNA module.
- v3 starts from v2.23 state and activates paired Ed25519 and ML-DSA-65 consensus at a scheduled height.

The explorer shows each lane's live state and lets a reader inspect blocks, transactions, accounts, validators, governance and parameters; connect Keplr, add a lane to Keplr, and sign stake and vote transactions.

Success: within five seconds of opening a lane, a reader knows whether it is healthy (head height, block time, signatures, endpoint status) and can reach its activity below.

## Positioning

Three lanes of one Phoenix lineage share chain-id `pledgeway-rehearsal-1` and the `terra` address prefix. The explorer treats the lane as a first-class, always-visible dimension, reads every lane directly from its public CometBFT RPC, and keeps Keplr signing lane-aware.

The pledgeway README names the evidence a lane comparison must record: the common source height, app hash, supply, staking balances and a Wasm query. The explorer's lane comparison exists to show that.

## Operating Context

- Readers work alongside join.pledge.pfc.zone (node setup, network manifest, liquid staking guide) and the Keplr browser extension.
- Milestone 14 stands up seven validators and shared RPC. Milestone 15 rehearses the seven-node demo upgrade. The explorer is the read surface for both.
- Reading happens in long monitoring sessions over dense figures. Signing happens in the same sitting.
- Each live lane has two public RPC providers (PFC primary and secondary). v3 has no public endpoints yet.

## Capabilities and Constraints

- Naming: the product is "Pledge Explorer". Lanes are "Pledge v1 · Baseline", "Pledge v2 · Core upgrade", "Pledge v3 · Hybrid consensus", matching join.pledge.pfc.zone.
- Data source is RPC only. Module queries go through the RPC's `/abci_query`; transactions through `/tx_search`, protobuf-decoded in the browser. LCD (REST) addresses stay in the chain config only because Keplr's chain info requires `rest`.
- The public RPC does not send cross-origin headers today. The LCD does. RPC-only needs `cors_allowed_origins` on the RPC, or a same-origin proxy in the explorer's nginx.
- Keplr: every lane offers an add-network button. Keplr keeps one network per chain-id, so it holds one lane at a time. The UI warns about this.
- Keplr is real by default: when the extension is present, Connect and Add to Keplr call it (connect, add the network, then read the address). The user reported that "the connect to keplr button doesn't actually add it to keplr", and a button named Add to Keplr must add the network. Without the extension the page says so and offers the install link; nothing pretends a wallet is there. Acting out a Keplr state without the extension is a prototype control only, grouped as "Act out, without Keplr", never remembered across reloads, and every message it produces starts with "Preview".
- Which lane Keplr holds: the user asked "can the website determine which lane it is on from KEPLR itself (by looking at which RPC node it is using perhaps?)". It cannot see the RPC. Keplr never gives a page the endpoints it stores: the chain info it returns to a page (its `ChainInfoWithoutEndpoints`) has `rpc` and `rest` set to `undefined`. It does return the rest of the entry. So the explorer gives each lane a recognisable name and explorer link when adding it ("Pledge v2 · Core upgrade", a link containing the lane's path) and reads those back after connecting. This also works for an entry added from another tab or host. An entry with another name is reported as not known, with its name shown, and the page says that Keplr does not share its RPC address. Limit: someone who later edits only the RPC in Keplr's settings leaves the name unchanged, so the page reports the lane the entry was added as.
- Switching Keplr's entry: while Keplr holds another lane, the wallet menu offers "Switch Keplr to <lane>". The explorer offers this lane's entry to Keplr and then reads the entry back. If Keplr now holds this lane it says so. If Keplr kept the old entry, it says that and asks the reader to remove the entry in Keplr's settings first. Whether Keplr replaces a user-added entry on a second suggest is not confirmed; the prototype handles both outcomes.
- Keplr scope: connect, view the reader's own balances, delegations, rewards and transactions, and sign delegate, redelegate, unbond, withdraw rewards and vote. The explorer broadcasts signed transactions to the lane being viewed.
- Signing in the prototype stops at the review in every mode, with the extension and without, and says so. No transaction is made up and none is added to a transaction list. Sample figures carry a sample mark where they appear: transactions, the connected account, and each validator's signed and missed counts.
- Lane and wallet: connecting identifies the reader. The lane on screen decides what the explorer reads and broadcasts to. Staking and voting stay available when Keplr holds another lane; the page says so, and the signing review asks for an acknowledgement before anything is signed.
- Lane identity: the site must show which lane it is showing without the reader looking for it. The user asked for it to be "VERY visible which lane you are in". Each lane colours the whole page its own way: top bar, lane rail, tab strip, page background, panels and lines. The top bar names the lane in words, and the browser tab icon and colour follow. Colour is never the only cue.
- Lane switching: a switcher in the top bar on every screen lists the three lanes with their live heads and returns to all lanes. It answers the user's request for "a way on the navbar to switch between lanes". The lane rail under the top bar stays as the strip of live heads and remains clickable.
- Lane colours: Pledge v1 keeps the brand navy and mint. Pledge v2 takes indigo and lilac. Pledge v3 takes umber and amber, the family of the colour that already marks the pending lane. Primary action and the live, warning and danger colours stay the same on every lane, so mint always means live and primary action. Secondary buttons and inputs take the lane's ground, and on v3 the informational note takes the lane's warm tone.
- Removed from the UI: CoinGecko market panels, buy buttons, the price calculator, the disconnected wallet box, and signing buttons hidden by CSS.
- New views are in scope: side-by-side lane comparison, and an xLUNA panel on the v2 lane.
- Languages: keep the language switcher. New screens fall back to English until they are translated.
- Inferred, not confirmed: existing `/pledge-1`, `/pledge-2`, `/pledge-3` paths stay valid, because join.pledge.pfc.zone links to them.
- Inferred, not confirmed: this round is a standalone clickable prototype under `design-vision/`, to be ported into the Vue 3, Tailwind and daisyUI app once approved.
- Undecided: whether lane chain-ids will diverge. The pledgeway README says to use one namespace and chain ID per lane and to sign for each chain ID; the live lanes still share one.

## Brand Commitments

- Pledgeway identity as shipped on join.pledge.pfc.zone: the brandmark (a skewed P in sea-mint with an ember flame); palette of ocean, sea, ember, ink, paper and muted; DM Sans for interface, Source Serif 4 for display, monospace for labels and data; small radii, flat hairline surfaces, mono uppercase data labels.
- Register chosen for the explorer: operator console. Ocean-dark and dense by default, with boxed panels, status lights and a lane ticker. Serif is reserved for the wordmark.
- Voice: plain, precise, operator-minded. "Practical finance, carefully operated." Brand code: Phoenix foundations, Financial purpose, Commercial coordination. "PFC network · Phoenix lineage."
- Market and price data leading a screen would make the result feel wrong.
- Pledge is a rehearsal network, and join.pledge.pfc.zone labels it as one.

## Evidence on Hand

- Product truth and lane definitions: the pledgeway workspace, PFC's repository for the chain platform (README, milestones, specs, and the join site source in `web/join`). It has no PRODUCT.md or DESIGN.md of its own.
- Chain data snapshot captured 2026-12-09 16:52 UTC from the public LCD and RPC: validators, pool, staking, slashing, governance and distribution parameters, supply, node version, latest block.
- Real proposal titles and statuses for #4858 to #4863 from the governance module. The live tally of #4863 was read from the running explorer.
- The seven-signature orbit and the network cards on join.pledge.pfc.zone.
- Absent: transactions. The RPC has indexed none since the fork, so prototype transactions are synthetic and labelled.
- Absent: validator logos. They load from Keybase identities at runtime and are not bundled.

## Product Principles

1. The lane is always in view. A reader never mistakes which lane they are reading or signing for.
2. Lane health first, activity second, the reader's own stake when Keplr is connected.
3. Read from the RPC an operator already runs. No price or market data leads.
4. Say what is true of a rehearsal network, including what is pending.
5. Standard explorer controls, finished carefully.

## Accessibility & Inclusion

Not established. Contrast, keyboard operation and focus are to be checked in the audit.
