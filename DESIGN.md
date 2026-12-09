---
name: Pledge Explorer
description: Operator console for the three Pledge lanes of Pledgeway's Phoenix lineage — lane-tinted, flat, mono-voiced.
colors:
  sea-mint: "#a3f0cb"
  sea-mint-hover: "#c4ffe1"
  on-accent: "#102c29"
  live-green: "#4fe3ac"
  ember: "#f2a65a"
  danger-coral: "#ff8378"
  info-sky: "#8ecdee"
  idle-slate: "#74909f"
  lilac: "#cdbbff"
  ocean: "#10283b"
  water: "#0b1d2c"
  well: "#0d2436"
  raise: "#16374e"
  ink: "#122f40"
  paper: "#faf9f5"
  line-blue: "#274a63"
  line-strong: "#3d5f78"
  text-bright: "#eefaf2"
  text-mid: "#b7cdd2"
  text-dim: "#a3c3cb"
  control: "#1d3b4c"
  control-hover: "#2c5063"
  control-text: "#dcf4e7"
  shell-text-4: "#9fb9c2"
  shell-btn-line: "#4f6f82"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, Times New Roman, serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  wordmark:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0.12em"
  data:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  xs: "2px"
  sm: "3px"
  md: "4px"
  lg: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  gutter: "20px"
components:
  button-primary:
    backgroundColor: "{colors.sea-mint}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 12px"
  button-primary-hover:
    backgroundColor: "{colors.sea-mint-hover}"
  button:
    backgroundColor: "{colors.control}"
    textColor: "{colors.control-text}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 12px"
  button-hover:
    backgroundColor: "{colors.control-hover}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.text-bright}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 12px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.text-mid}"
    rounded: "{rounded.sm}"
    height: "22px"
    padding: "0 8px"
  chip-live:
    backgroundColor: "transparent"
    textColor: "#8ff0cd"
  panel:
    backgroundColor: "{colors.ocean}"
    textColor: "{colors.text-bright}"
    rounded: "{rounded.lg}"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.text-bright}"
    rounded: "{rounded.md}"
    height: "38px"
    padding: "0 12px"
---

# Design System: Pledge Explorer

## Overview
**Creative North Star: "Operator console"**
Pledge Explorer is an ocean-dark, dense working surface for people who run lanes. Boxed panels sit on a deeper water ground, status is a flat 8px LED, live head heights tick in the lane rail like a ticker strip, and every figure speaks in a monospace data voice. The console borrows its calm from Pledgeway's shipped brand as pinned on join.pledge.pfc.zone — sea, ember, ink, paper, small radii and flat hairline surfaces — and it borrows its discipline from the explorer category: standard blocks, transactions, staking, governance and parameter controls, finished carefully. Source Serif 4 appears exactly once, on the lineage-home title, because serif is reserved for the wordmark.

The lane is the permanent frame. Three live heads sit in a rail above every screen; opening a lane retints the whole room — top bar, tab strip, ground, panels, lines and the signature orbit — so the version on screen is visible before a word is read. Colour never works alone: the laneplate names the lane in the top bar, the page title carries it, and the browser tab icon and colour follow. While the room changes colour, the controls hold still: sea-mint fills primary action and live state on every lane.

The console refuses the category default of a chain list in a sidebar under a market-price panel. No market or price data leads a screen — a confirmed rejection of this build. A screen answers "is this lane healthy" first (head height, block time, signatures, endpoint), then "what is it doing" (latest block, recent blocks, the active proposal, validators), then the reader's own stake once Keplr is connected.

**Key Characteristics:**
- Ocean-dark and dense by default; boxed panels on a deeper water ground; boxed hairline surfaces everywhere.
- Flat depth: 1px lines and tonal layering only; no shadows until an overlay floats above the page.
- One accent pair: sea-mint acts and signals live, ember warns and marks pending.
- Lane tints (v1 mint on ocean, v2 lilac on indigo, v3 amber on umber) recolour the room, never the primary buttons or state colours.
- Monospace data voice with uppercase tracked labels; DM Sans for every interface word; Source Serif 4 for the wordmark alone.
- Signature move: the seven-node signature orbit, drawn live in the latest-block panel; colour never the only lane cue.

## Colors
A deep ocean console lit by one sea-mint action colour and one ember warning colour, with lane tints that recolour the room without ever touching the controls.

### Primary
- **Sea-Mint** (#a3f0cb): the only primary fill — primary buttons, the selected segmented option, link colour, selection tint, and the v1 lane mark. Its hover lift is #c4ffe1, with deep sea-ink **on-accent** (#102c29) for text set on it. It stays identical in both themes.
- **Live Green** (#4fe3ac): the flat LED and uptime-bar green for a healthy lane; its text companion #8ff0cd colours "Live"/"Signed"/"Success" labels and the live chip outline. Both themes' top bar, lane rail and tab strip keep these ocean-state colours even in the light theme.
- **Deep Sea Ink on Mint** (#102c29): text and icons on every mint fill.

### Secondary
- **Ember** (#f2a65a): warning, pending, the focus ring, text selection, the block proposer in the orbit, the fork mark in the lineage chart, and the v3 lane mark — one amber family for everything that asks for attention but is not an action.
- **Danger Coral** (#ff8378): missed blocks, rejected proposals, failed transactions; text companion #ff9a93.
- **Info Sky** (#8ecdee): informational banners and notes; text form on the v3 lane shifts to the amber family (#f0b984 dark, #8a5518 light).
- **Idle Slate** (#74909f): the LED and dashed track for a lane that has not launched.

### Tertiary
- **Lane marks**: **v1 Mint** — the sea-mint value #a3f0cb; **v2 Lilac** (#cdbbff); **v3 Amber** — the ember value #f2a65a. The mark colours the laneplate border and text, the active rail tab underline, the browser-tab favicon stroke and the lane switcher.
- **Lane tint families**: opening a lane retints the page's surfaces through `html[data-lane]` token overrides, in both themes. v2 · Core upgrade takes an indigo room — shell #23183f, ground #161221, panel #1e1440, well #171030, raise #281c52, lines #3b2f6b/#4e4180 (light theme: ground #eeebf6, panel #fcfbfe, lines #d3cce4/#b3a8cc). v3 · Hybrid consensus takes an umber room — shell #402917, ground #1c130d, panel #312016, well #241711, raise #4a3020, lines #6b4c38/#7f5f49 (light theme: ground #f3eee8, panel #fffdfa, lines #ddd1c5/#c2b09f). Each tint also recolours the orbit rings, the control-button ground and the hairlines to its own family. Primary fills, LEDs, warning, danger, idle and tally colours are the same on every lane, so mint always means live and act.

### Neutral
- **Ocean** (#10283b): the shell and default panel colour — top bar, lane rail, panels in the dark theme.
- **Water** (#0b1d2c): the page ground beneath the panels; the module tab strip sits on it.
- **Well** (#0d2436): recesses — inputs, code, raw JSON, meter tracks, the dot grid behind the orbit.
- **Raise** (#16374e): hover raise on rows, list items and quiet buttons.
- **Ink** (#122f40) and **Paper** (#faf9f5): the brand's light pair; the light "paper" theme rebuilds the room as ground #eef1ea, panel #ffffff, well #f3f6f0, raise #e9efe7, lines #d6dbd6/#b3c3b7, text ramp #122f40/#344d58/#5b7770, live darkened to #14805f, ember darkened to #a97521, danger #b23f31, info #1f6f94, idle #93a3a0, focus #d18f22 — links deepen to #07664f and the focus ring to #d18f22 while the mint fill itself does not change.
- **Line Blue** (#274a63) and **Strong Line** (#3d5f78): the two 1px rule weights — outer panel borders, table heads and readout grids on line-blue, control and chip borders on strong line. Internal panel dividers are hairlines, an accent-tinted wash at ~9–10% alpha.
- **Text ramp**: **Bright** (#eefaf2) for values and headings, **Mid** (#b7cdd2) for supporting prose, **Dim** (#a3c3cb) for labels, counts and quiet metadata.
- **Control** (#1d3b4c, hover #2c5063, text #dcf4e7): the default button in the page area; it follows each lane's surface family like every other surface.
- **Shell Text 4** (#9fb9c2, `--shell-text-4`): the quietest of the shell's own four text ranks — the search button's placeholder text, the lane tabs' "· tag" suffix and the rail's "2 of 3 lanes live" note.
- **Shell Button Line** (#4f6f82, `--shell-btn-line`): the 1px border of every top-bar and rail control and of the "All lanes" laneplate; the same value is the page-area control border default (`--ctl-border`) in the dark theme.

### Named Rules
**The Mint Means Act Rule.** Sea-mint is the only fill a primary action, a selection or a live state may take, and it is identical on every lane and in both themes. Lane marks own identity only — they may colour a room, never a button's fill or a status light.

**The Ember Warns Rule.** Ember and its amber family carry everything that waits or warns — pending lanes, warning banners, the focus ring, the proposer, the fork — and never carry primary action. State words take the darker text companions (#f2a65a warn, #ff9a93 danger) for contrast on dark grounds.

## Typography
**Display / Wordmark — Source Serif 4** (with Georgia, Times New Roman fallbacks): a warm text serif used exactly once per screen set — the lineage-home title. It never sets section headings, panel titles or body copy; the wordmark is its whole territory.
**Interface — DM Sans** (system-ui fallbacks): a quiet geometric sans that sets every word of interface — page titles, panel titles, prose, buttons, banners. Body runs 400 at 0.8125rem/1.5; headings tighten tracking slightly (-0.01em to -0.02em).
**Data and labels — system monospace** (SF Mono, Menlo, Consolas): the data voice. All figures use tabular numerals; all data labels are 500-weight uppercase with 0.12em tracking. If a string is a height, hash, address, version or amount, it is mono.

### Hierarchy
- **Display** (Source Serif 4 600, 1.75rem/1.1, -0.025em): the lineage-home title only; drops to 1.25rem under 640px.
- **Wordmark** (DM Sans 700, 17px, -0.02em): the "Pledge Explorer" text beside the brandmark in the top bar; the footer brand and the top bar under 640px step it to 15px.
- **Headline** (DM Sans 700, 1.25rem/1.25, -0.02em): each page's h1, usually paired with a status LED and the lane name.
- **Title** (DM Sans 600, 0.875rem/-0.01em): panel headers with their 16px icon; dialog and drawer headers use 1rem.
- **Body** (DM Sans 400, 0.8125rem/1.5): default text; notes and hints at 0.75rem, reading measure capped near 28rem (about 70 characters).
- **Label** (mono 500, 0.6875rem, uppercase, 0.12em tracking): readout labels, table column heads, field labels, dialog item kinds.
- **Data** (mono 500, 0.875rem/1.4, tabular numerals): readout and mini figures; lead figures at 1.25rem; counts at 0.6875rem.

## Layout
The shell is a fixed vertical stack, sticky at every width: a 52px top bar (brandmark, laneplate switcher, Pledgeway links, then search, language, Keplr and theme controls), a 46px lane rail beneath it (three lane tabs with LEDs and live head heights, plus the synced-endpoint readout), and a 40px module tab strip on the water ground. Content lives in a 1440px maximum width with a 20px gutter (12px under 640px); the page keeps the footer at the viewport bottom on short screens.

Panels compose in a 12px-gap grid: `g2`/`g3` equal columns, a 2:1 `split` for main-plus-side, and a 1.25:1 pairing inside the latest-block panel. The readout row — a lane's health figures — is an auto-fit grid (cells from 178px) whose 1px gaps show line-blue as internal rules. Tables are the dense workhorse: 7–8px by 14px cell padding, hairline row rules, right-aligned numerals.

Breakpoints, as observed: 1240px (top nav links yield, search narrows), 980px (all grids collapse to one column, the orbit centres), 640px (compact chrome — 50px top bar, 44px rail, labels wrap, readout becomes two columns, secondary button text yields to icons), 480px and 360px (prototype control shrinks, brand name yields).

### Named Rules
**The Lane Is the Frame Rule.** The top bar and lane rail are sticky and always present, and the lane's tint covers the whole page — shell, tab strip, ground, panels, lines and the orbit. Identity is never colour alone: the laneplate names the lane in the top bar, the document title carries it, and the favicon and browser chrome colour follow.

## Elevation & Depth
The console is flat. Panels, cards, rows and buttons carry no shadows; depth is told by 1px hairlines and by tonal layering — water ground, ocean panel, well recess, raise hover — a four-step tonal ladder that reads as inset and raised without a single blur. Overlays lift: a popover or dialog floats over a dark scrim, the drawer slides over one, and a toast floats at the bottom edge; these are the only shadowed surfaces on any screen.

**Shadow Vocabulary**
- **Overlay lift** — `0 16px 40px rgba(3,10,16,.55)` (light theme `rgba(18,47,64,.18)`): applied only to popover, dialog, drawer and toast, always together with a strong-line 1px border.
- **Scrim** — `rgba(6,17,26,.74)` (light `rgba(18,47,64,.48)`): the full-viewport dim behind dialog and drawer.

### Named Rules
**The Flat Console Rule.** Nothing on the page plane casts a shadow; separation is a 1px line or a tonal step. Reserve `box-shadow` for surfaces that float above the page — popover, dialog, drawer, toast — and never as decoration on panels or cards.

## Shapes
Small, boxy radii keep the console reading as instruments, not cards. Panels, popovers, dialogs, the drawer and banners round at 6px; buttons, inputs, the laneplate and segmented options at 4px; chips, code and keyboard hints at 3px. Square status marks round at 2px — legend swatches, the lane switcher's swatches and the consensus bit cells — the smallest step above square. Everything is edged with a 1px border — panels on line-blue, controls and overlays on strong line — and active tabs are marked by a 2px bottom rule (sea-mint accent-line for module tabs, the lane mark for lane tabs).

Corners of status are geometry too: the LED is a flat 8px circle (live pulses a brief expanding ring when a new block lands), validator monograms are 28px or 36px circles, and meters are 6–10px rounded tracks. Icons are a hand-set 16px inline-SVG set, one 1.5-weight stroke, `currentColor`, never an icon package or an image. The signature orbit and lineage chart are SVGs on the same vocabulary: 1px elliptical rings over a 13px dot grid, a dashed ember fork line, dashed idle track for the unlaunched lane, hollow dashed nodes for missed signatures.

## Components
**Buttons.** Plain-spoken and rectangular. **Primary** (32px tall, 0 12px padding, 4px radius, sea-mint fill, ink text, 600): one per screen, the act the screen exists for. **Default** (control ground, control-text): ordinary actions. **Quiet** (transparent, strong-line border): cancel, back, secondary paths. **Small** is 26px with 12px text for table rows and panel feet; **icon-only** is a 32px square. Hover fills the next tonal step; disabled drops to 45% opacity; focus-visible is a 2px ember ring offset 2px. In the top bar and rail the shell variant (`oceanbtn`) uses the shell's own button ground so controls stay legible on every lane tint.

**Status.** A flat 8px LED plus a 600-weight word: live (green), warn (ember), danger (coral), idle (slate). No glow, no gradient — a lane's health reads as a lit dot. Chips are the outline cousin: 22px tall, 3px radius, 11px mono, 1px border in the state colour with matching text and no fill.

**Panels.** The unit of the page: 6px radius, 1px line-blue border, panel ground, a 42px header (16px stroke icon, 14px/600 title, optional mono meta at right) over a 14px-padded body, over an optional hairline-ruled footer. Bodies may run flush for tables and lists that bleed to the panel edge.

**Readout row.** The health strip: a bordered grid of stat cells split by 1px line-blue rules, each a mono uppercase label over a mono tabular figure, the lead figure at 1.25rem. It opens lane pages and detail pages alike.

**Data lists.** `kv` — a two-column definition list with hairline rules and uppercase mono labels — answers "what is it doing"; `mini` — an auto-fit grid of the same cells — shows the reader's own balances. Governance tallies are a stacked 10px bar (yes/no/abstain/veto in #4fd1a1/#ff8378/#7d97a6/#c9403a) with a swatch legend; voting-power bars are 80px, 6px tracks.

**Tables.** Full-width, 13px, uppercase mono column heads, hairline row rules, tonal row hover, right-aligned mono numerals, hashes truncated with copy affordances. The lane-comparison table (`cmp`) leads with its row labels in the same mono uppercase voice.

**Navigation.** Top bar (shell ground, always): brandmark plus wordmark, the laneplate switcher naming the current lane in its colour, outbound Pledgeway links, then the 300px search button (with ⌘K hint), language, Keplr and theme buttons. Lane rail: three tabs, each LED + name + tag + live mono head height, the active one underlined in its lane colour. Module tabs: 40px strip on the water ground, active tab underlined in sea-mint, mono count badges, disabled tabs at 60% opacity on the pending lane.

**Lane switcher.** A popover of three rows, each with a lane-coloured swatch, the lane name in its colour, LED and live head; a divided final row returns to "All lanes · Phoenix lineage". Words and swatch together, never colour alone.

**Inputs and segmented control.** Inputs are 38px, well ground, strong-line border, mono 1rem figures with a 2px ember inset focus ring; a Max button rides alongside. The segmented control is borderless text buttons where the chosen one takes the mint fill — used for validator sets, proposal statuses, vote options and fee tiers.

**Overlays.** Popovers anchor below their control (340px max, 6px radius, strong-line border, overlay-lift shadow, 0.16s rise); dialogs centre over the scrim (620px max) for search and "What is real?"; the signing drawer slides from the right (420px max, 0.22s cubic-bezier(.2,.8,.2,1)) through a Review → Keplr signature → Broadcast → Included steps rail with a lane box naming the lane and RPC; toasts confirm at bottom-centre for 2.6s in three kinds — ok with the check icon in live-text, warn with the alert icon in warn-text announced as an alert, and info with the info icon — drawing only on the state palette. All close on Escape and restore focus.

**Banners and empty states.** Banners are tinted rows (warn at 10% alpha, info at 10%) with an icon, a bold lead and plain prose — lane-mismatch warnings and "these rows are sample data" live here. Empty states centre a 20px icon, a 14px/600 title and a measured sentence, with the next action as a button.

**Signature components.** The **signature orbit**: the join site's seven-signature orbit drawn live — one node per validator sized by voting power on 1px rings over a dot grid, filled mint when it signed, dashed hollow when it missed, ember for the proposer with its converging line drawn in, labels placed by collision-avoidance. The **lineage chart**: a shared height axis from the Phoenix fork, ember dashed fork mark, live tracks ending in haloed heads with mono heights, dashed idle track for v3, and a drift bracket naming the gap in blocks and time. Uptime is a 100-bar signed-block window, missed blocks hollow with an inset 1px coral ring; a transaction sparkline sits above recent blocks.

## Do's and Don'ts
### Do:
- **Do** keep primary fills and state colours identical on every lane: sea-mint #a3f0cb acts, live green #4fe3ac signals health, ember #f2a65a warns — retint only the shell, tab strip, ground, panels, wells, lines, control-button ground and the orbit.
- **Do** set every figure and hash in the monospace data voice with `font-variant-numeric: tabular-nums`, under uppercase 0.6875rem/0.12em mono labels.
- **Do** name the lane in words wherever its colour appears — the laneplate, the page title, the favicon — so colour is never the only cue.
- **Do** keep status a flat 8px LED and depth a 1px hairline or a tonal step; put `box-shadow` only on popover, dialog, drawer and toast.
- **Do** state plainly what is real: sample and preview figures carry a chip or banner, and signing reviews name the lane and RPC before anything is signed.

### Don't:
- **Don't** lead a screen with market or price data — the confirmed rejection of this build; a screen leads with lane health.
- **Don't** put shadows on panels, cards, rows or buttons, and don't add accent bars down card edges or eyebrow labels above headings — separation is hairlines and tonal steps only.
- **Don't** set headings, panel titles or body copy in Source Serif 4; the serif belongs to the wordmark title alone.
- **Don't** fill status chips with colour or glow a LED; chips are 1px outlines, LEDs are flat dots.
- **Don't** mark a lane by its tint alone — the same tint family must always travel with the lane's name and, in overlays and reviews, the RPC it will broadcast to.
