---
version: 1
slug: "design-vision-index-html"
primary_target: "design-vision/index.html"
related_targets: []
---

# Pledge Explorer clickable prototype

## Scope
Standalone clickable prototype at design-vision/index.html. Screens: lineage home, lane overview, staking (list and validator), governance (list and proposal), blocks (list and block), transactions (list and transaction), uptime, parameters, IBC, consensus, Cosmwasm, xLUNA on v2, account, and the Keplr flow (connect, add network, lane warning, signing). Ocean and paper themes, desktop and mobile.

## Mode
Operate.

## Audience
Operators, validators and the PFC team, with engaged delegators. See PRODUCT.md.

## Job
Answer "is this lane healthy" in five seconds, then "what is it doing", then act on the reader's own stake with Keplr.

## Proof
- Lane, validator, parameter, proposal, IBC and Wasm figures are a snapshot captured 2026-12-09 16:52 UTC.
- Transactions, the connected account, block hashes and per-validator missed-block counts are synthetic and labelled.
- With the Keplr extension installed, add-network and connect call the real extension, by default. The user asked for this after finding "the connect to keplr button doesn't actually add it to keplr".
- Without the extension the page says Keplr is not installed and offers the install link. The prototype control can act out a Keplr state under "Act out, without Keplr"; every such message starts with "Preview", and a reload returns to the truth.
- Signing stops at the review with the extension and without it. Nothing is signed or broadcast, no transaction is made up, and the review says so.
- Keplr does not share the RPC address of a network with a page. After connecting, the lane Keplr holds is read from the entry's name, which this site sets when adding a lane. The wallet menu can switch Keplr's entry to the lane on screen and reads the result back.

## Constraints
- RPC-only data model. LCD appears only as Keplr's REST address.
- No market or price data.
- Standard explorer controls. No eyebrow labels, no accent bars down card edges, flat LEDs.
- Language switcher kept. Non-English falls back to English.
- Existing /pledge-1, /pledge-2 and /pledge-3 paths stay valid.

## Direction contract

### THESIS
Pledge is one Phoenix lineage running as three live lanes that share a chain-id. A generic multi-chain explorer hides that behind a chain picker. This console makes the lane the permanent frame: a rail of three live heads sits above every screen, and Keplr signing is lane-aware. It refuses the category default of a chain list in a sidebar under a market-price panel.

### OWN-WORLD
Pledgeway's palette as a working console. An ocean shell, with the top bar and lane rail in #10283b, over a deeper water ground. Each lane then retints that shell, as the user asked: Baseline keeps the ocean, Core upgrade takes an indigo shell, and Hybrid consensus, the lane still pending, takes an umber one from the ember family. The tint covers the whole page: shell, tab strip, ground, panels, lines and the orbit. Primary action and the live, warning and danger colors stay the same on every lane, so mint always means live and act; secondary controls take the lane's ground. Boxed panels with 1px hairlines, 5 to 6px corners and no shadows. Sea-mint carries primary action, current selection and live state. Ember carries pending, warning and the block proposer. DM Sans sets every word of interface. Monospace sets only data and its short labels. Status is a flat LED. With content removed it is still recognisable by the ocean-over-water banding, the monospace data voice and the mint and ember pair.

### STORY
The reader lands on the lineage view and sees at once that Pledge runs as three lanes from one Phoenix fork, which are live, and how far their heads have drifted. Opening a lane keeps the other lanes' heads in the rail, recolors the whole page, names the lane beside the wordmark and swaps the browser tab icon, so two lanes open in two tabs are told apart at a glance and never by color alone. A switcher in the top bar moves between lanes without going home. The first screen answers "is it healthy" through head height, block time, signatures and endpoint, then "what is it doing" through the latest block, recent blocks, the active proposal and validators. With Keplr connected the reader sees their own stake and signs a delegate or vote through a review that names the lane and the RPC it broadcasts to. When Keplr's entry came from another lane, a warning says so and asks for acknowledgement before anything is signed. The lane Keplr holds is read from the entry's name, and the wallet menu can switch Keplr's entry to the lane on screen.

### FIRST VIEWPORT
Lineage home at 1440 by 900. Top bar 52px: brandmark and "Pledge Explorer", then a lane switcher on every screen: "All lanes" on the lineage home, the current lane's name in its color on a lane page, opening a menu of the three lanes with their live heads and a way back to all lanes. Right-aligned search, language, Keplr and theme controls. On a lane page the ground, panels and lines take the lane's color as well as the shell. Lane rail 46px: three lane tabs with LEDs and live heads. Below, a 20px gutter, then a serif title "Pledge Explorer" with one line of explanation and the primary action "Open Pledge v1" at the right. The work area splits two to one: left, the lineage chart on a shared height axis from the Phoenix fork, one track per lane ending in its live head, with a drift bracket between v1 and v2; right, a lane drift readout of head gap, time gap, chain ID, genesis, app hash and active set. The comparison table begins inside the first viewport. The lane overview opens on a health readout row, then the latest block with the orbit at left and endpoint and governance panels at right, then recent blocks beside the reader's stake.

Signature move: the orbit. The join site's seven-signature orbit, drawn live in the latest-block panel. One node per validator, sized by voting power, filled when it signed, ember at the proposer, with each signer's line converging on the block.

### FORM
seed: none (pinned). Pinned by the user's words: "look @ join.pledge.pfc.zone" for the world, and "Operator console", "Ocean-dark and dense by default: boxed panels, status lights, ticker strips. Serif reserved for the wordmark" for the register, confirmed as "Treat the brand as pinned". The lane tints were added on the user's later requests: "is there a way the site can tell which version it is running on ? maybe a different color/nav bar ?" and "need a way on the navbar to switch between lanes. also make the background of the page lane-specific.. so it is VERY visible which lane you are in". Layout, navigation and controls are the standard shell of a block explorer, as Operate mode requires.

### FINISH
unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Open decisions
- Whether lane chain-ids diverge. Until they do, Keplr holds one lane at a time.
- Whether a LUNA fiat price appears anywhere outside leading screens.
