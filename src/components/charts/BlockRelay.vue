<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from 'vue';
import { useBaseStore } from '@/stores/useBaseStore';
import { useBlockchain } from '@/stores/useBlockchain';
import { useStakingStore } from '@/stores/useStakingStore';
import { avatarOf } from '@/libs/avatars';
import { consensusAddress, monogram } from '@/libs/validators';
import { isCommit } from '@/libs/misc';
import type { Block } from '@/types';
import { edition } from '@/libs/edition';

// The latest blocks as a stream of tiles, each carrying the logo of the validator that proposed it, coloured by it
// and tied down to it on a line of the active set, where a validator stands taller for more voting power. What is
// drawn grows with the blocks on show and not with the validators, so a set of a hundred reads like one of seven. A
// filled node signed the latest block, an ember one proposed it, and a crossed-out one did not sign.

interface Node {
  address: string;
  moniker: string;
  // What it is named by on the line, and the initials it gets where it has no logo.
  label: string;
  mark: string;
  identity?: string;
  share: number;
  x: number;
  // The centre of the node, at the top of its stem.
  y: number;
  r: number;
  // Whether it signed the latest block, and whether it did not: neither, until one is read.
  signed: boolean;
  missed: boolean;
  proposer: boolean;
  // Whether it proposed one of the blocks on show, which its outline says.
  tied: boolean;
  tint: string;
}

interface Tile {
  key: string;
  height: string;
  x: number;
  // Where the validator that proposed it stands, where the active set has it.
  at?: number;
  // The proposer's logo, and the initials that stand in where there is none.
  logo: string;
  mark: string;
  tint: string;
  // How much of the active set's voting power signed it, and how many validators.
  signed: number;
  signers: number;
  txs: number;
}

interface Name {
  // The validator it names, and where the name lies: its middle, its line, and how wide it is.
  i: number;
  at: number;
  row: number;
  w: number;
  // Whether the validator did not sign, which puts a cross first.
  miss: boolean;
}

const W = 420;
const H = 256;
// The stream: as many blocks as there are tiles, and a place for the next one.
const SHOWN = 6;
const SIDE = 40;
const PITCH = 54;
const LEFT = (W - (SHOWN + 1) * PITCH + PITCH - SIDE) / 2;
const TOP = 18;
// In a tile: the proposer's logo in a round badge, and along the foot how much of the set signed.
const FACE_Y = TOP + 16;
const FACE_R = 13;
const PAD = 2;
const SIGN_Y = TOP + SIDE - 8;
// The line of validators.
const BASE = 198;
const FROM = 18;
const TILL = W - 18;
const TALLEST = 58;
// The names, which go under the line on two lines at most: first what proposed the blocks on show, then what did
// not sign the latest.
const NAME_Y = 228;
const NAME_STEP = 15;
const NAMED = 7;
const LETTER = 6.7;
const GAP = 8;
// The room a cross takes before the name of a validator that did not sign.
const CROSS = 9;

const base = useBaseStore();
const blockchain = useBlockchain();
const staking = useStakingStore();

// One colour for a validator, from its name, wherever it is drawn. The strength and lightness follow the theme.
function tintOf(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return `${hash % 360} var(--face-s) var(--face-l)`;
}

// What a node is named by: the first word of its name, kept short. Marks that are no letters, emojis among them,
// are left out, and a name that starts with "The" keeps what follows it.
const shortName = (name: string) => {
  const words = name
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const kept = /^the$/i.test(words[0] || '') ? words.slice(0, 3).join(' ') : words[0] || '?';
  return kept.length > 14 ? `${kept.slice(0, 12)}…` : kept;
};

// Each logo is cut round to its badge by its own clip, which takes a name that is unique in the page.
const id = useId();
// Logos that would not load, which get the initials instead of a blank badge.
const broken = reactive(new Set<string>());

// The validators, by the addresses they sign with, that signed a block.
const commitsOf = (block: Block) =>
  new Set(
    (block?.block?.last_commit?.signatures || [])
      .filter((s) => isCommit(s.block_id_flag))
      .map((s) => s.validator_address),
  );

// The blocks the store holds: it adds each as it arrives, and a page just opened can hold the latest before the rest.
const held = computed<Block[]>(() => {
  const list = base.recents.filter((b) => b?.block?.header?.height);
  const latest = base.latest;
  const last = list[list.length - 1]?.block_id?.hash;
  if (latest?.block?.header?.height && last !== latest.block_id?.hash) list.push(latest);
  return list;
});
// How many of some blocks stand, one after another, right before a height, as far as `most`.
const runBefore = (blocks: Block[], height: number, most: number) => {
  let n = 0;
  const stood = (k: number) => Number(blocks[blocks.length - 1 - k]?.block?.header?.height);
  while (n < blocks.length && n < most && stood(n) === height - n - 1) n += 1;
  return n;
};

// The blocks on show, the oldest first. The store keeps only what arrived since it was opened, so the stream would
// fill a tile at a time: the few before the first of those are read here once, that it be full from the first moment.
const earlier = ref<Block[]>([]);
let reading = false;
// Another lane, or another endpoint, is another run of blocks.
watch([() => blockchain.chainName, () => blockchain.node], () => (earlier.value = []), { flush: 'sync' });
watch(
  [() => blockchain.chainName, () => blockchain.node, held],
  async ([lane, client, list]) => {
    const first = list[0];
    const missing = SHOWN - list.length;
    if (!first || missing <= 0 || reading) return;
    // How many blocks there are before the first one held, as many as the stream has room for.
    const height = Number(first.block.header.height);
    const count = Math.max(0, Math.min(missing, height - 1));
    // Read already, and all of them. Where some of the reads failed they are tried again as each block arrives.
    if (runBefore(earlier.value, height, count) === count) return;
    reading = true;
    const read = await Promise.all(Array.from({ length: count }, (_, i) => client.block(height - count + i).catch(() => null)));
    reading = false;
    if (lane !== blockchain.chainName || client !== blockchain.node) return;
    earlier.value = read.filter((b): b is Block => !!b?.block?.header?.height);
  },
  { immediate: true },
);
const shown = computed<Block[]>(() => {
  const list = held.value;
  // Of those read, only the ones that stand right before the first block held belong with them.
  const n = list.length ? runBefore(earlier.value, Number(list[0].block.header.height), earlier.value.length) : 0;
  return [...(n ? earlier.value.slice(-n) : []), ...list].slice(-SHOWN);
});

const nodes = computed<Node[]>(() => {
  const set = staking.validators
    .filter((v) => v.status === 'BOND_STATUS_BONDED')
    .slice()
    .sort((a, b) => Number(b.tokens || 0) - Number(a.tokens || 0));
  const total = set.reduce((sum, v) => sum + Number(v.tokens || 0), 0);
  const most = Number(set[0]?.tokens || 0);
  // Nothing can be said of signing until a block is read.
  const read = !!base.latest?.block?.header?.height;
  const commits = commitsOf(base.latest);
  const proposer = base.latest?.block?.header?.proposer_address;
  const proposed = new Set(shown.value.map((b) => b.block.header.proposer_address));
  const step = set.length > 1 ? (TILL - FROM) / (set.length - 1) : 0;
  return set.map((v, i) => {
    const address = consensusAddress(v);
    const name = v.description?.moniker || address;
    const share = total ? Number(v.tokens || 0) / total : 0;
    const tied = proposed.has(address);
    const missed = read && !commits.has(address);
    // A node is the size its power gives, as far as the line leaves room for it. One that proposed a block on show,
    // or did not sign the latest, is kept large enough to be picked out in a crowd.
    const room = set.length > 1 ? (step - 0.8) / 2 : 14;
    const r = Math.max(tied || missed ? 3 : 1.2, Math.min(4 + Math.sqrt(share) * 18, room));
    const stem = most ? Math.sqrt(Number(v.tokens || 0) / most) * TALLEST : 0;
    return {
      address,
      moniker: name,
      label: shortName(name),
      mark: monogram(name),
      // The Keybase identity its logo comes by, if it has one.
      identity: v.description?.identity,
      share,
      x: set.length > 1 ? FROM + i * step : W / 2,
      y: BASE - stem - r,
      r,
      signed: read && commits.has(address),
      missed,
      proposer: read && proposer === address,
      tied,
      tint: tintOf(name),
    };
  });
});

const stream = computed<Tile[]>(() => {
  const line = nodes.value;
  const place = new Map(line.map((o, i) => [o.address, i]));
  return shown.value.map((b, i, all) => {
    const at = place.get(b.block.header.proposer_address);
    const who = at === undefined ? undefined : line[at];
    const commits = commitsOf(b);
    // Only the proposers on show are asked for their logos, which keeps what is asked of Keybase to a handful.
    const logo = who ? avatarOf(who.identity) : '';
    return {
      key: b.block_id?.hash || b.block.header.height,
      height: b.block.header.height,
      // The blocks held sit where the newest would, beside the place of the next one.
      x: LEFT + (SHOWN - all.length + i) * PITCH,
      at,
      logo: logo && !broken.has(logo) ? logo : '',
      mark: who ? who.mark : '?',
      tint: who ? who.tint : '',
      signed: line.reduce((sum, o) => sum + (commits.has(o.address) ? o.share : 0), 0),
      signers: commits.size,
      txs: b.block.data?.txs?.length || 0,
    };
  });
});
const newest = computed(() => stream.value[stream.value.length - 1]);
// The validator that proposed the latest block, where the next pulse rings out.
const proposer = computed(() => nodes.value.find((n) => n.proposer));

// The order the nodes are drawn in: the plain ones first, that those which stand out lie over their neighbours.
const drawn = computed(() => {
  const rank = (o: Node) => (o.proposer ? 2 : o.missed || o.tied ? 1 : 0);
  return [...nodes.value].sort((a, b) => rank(a) - rank(b));
});

// A thread leaves the middle of a tile's foot and comes to its validator from above.
const thread = (tile: Tile): string => {
  const o = nodes.value[tile.at as number];
  const x1 = tile.x + SIDE / 2;
  const y1 = TOP + SIDE + 4;
  const x2 = o.x;
  const y2 = o.y - o.r - 3;
  const bend = (y2 - y1) * 0.55;
  return `M${f(x1)} ${f(y1)}C${f(x1)} ${f(y1 + bend)} ${f(x2)} ${f(y2 - bend)} ${f(x2)} ${f(y2)}`;
};

// A cross, which marks a validator that did not sign.
const cross = (x: number, y: number, k: number) =>
  `M${f(x - k)} ${f(y - k)}l${f(2 * k)} ${f(2 * k)}m0 ${f(-2 * k)}l${f(-2 * k)} ${f(2 * k)}`;

// A name with a cross: the letters sit in what is left of its width, after the cross's place at the left end.
const textAt = (name: Name) => (name.miss ? name.at + CROSS / 2 : name.at);
const crossAt = (name: Name) => name.at - (name.w - CROSS) / 2 - 1.5;

const names = computed<Name[]>(() => {
  const line = nodes.value;
  if (!line.length) return [];
  // A name takes the room of its letters, and of a cross first where the validator did not sign.
  const width = (i: number) => line[i].label.length * LETTER + 2 + (line[i].missed ? CROSS : 0);
  const entry = (i: number, at: number, row: number): Name => ({ i, at, row, w: width(i), miss: line[i].missed });
  // Where there is room to name every validator, each is named under its own node, on the first line that is clear.
  if (line.length <= NAMED) {
    const ends = [FROM, FROM];
    return line.map((o, i) => {
      const row = o.x - width(i) / 2 < ends[0] + GAP ? 1 : 0;
      const at = Math.min(Math.max(o.x, FROM + width(i) / 2), TILL - width(i) / 2);
      ends[row] = Math.max(ends[row], at + width(i) / 2);
      return entry(i, at, row);
    });
  }
  // Else, on the first line, each that proposed a block on show, the latest first: from left to right, each name
  // under its node where that is clear of the one before, and further along where not.
  const picks: number[] = [];
  for (const tile of [...stream.value].reverse()) {
    if (tile.at !== undefined && !picks.includes(tile.at)) picks.push(tile.at);
  }
  // And on the second, each that did not sign the latest block, the most powerful first.
  const faults = line.map((o, i) => (o.missed ? i : -1)).filter((i) => i >= 0);
  const place = (keep: number[], row: number) => {
    const laid = keep.map((i) => entry(i, 0, row)).sort((a, b) => line[a.i].x - line[b.i].x);
    laid.forEach((o, k) => {
      o.at = Math.max(line[o.i].x, k ? laid[k - 1].at + (laid[k - 1].w + o.w) / 2 + GAP : FROM + o.w / 2);
    });
    // The last back inside the frame, and each before it as far as that leaves room for.
    for (let k = laid.length - 1; k >= 0; k--) {
      const limit =
        k === laid.length - 1 ? TILL - laid[k].w / 2 : laid[k + 1].at - (laid[k + 1].w + laid[k].w) / 2 - GAP;
      laid[k].at = Math.min(laid[k].at, limit);
    }
    return laid;
  };
  // A line of names fits once no more than one is on it, or the first lies inside the frame.
  const fits = (laid: Name[]) => laid.length <= 1 || laid[0].at - laid[0].w / 2 >= FROM - 0.01;
  let top = place(picks, 0);
  // Where the names do not fit, the one that proposed least recently gives way.
  while (!fits(top)) {
    picks.pop();
    top = place(picks, 0);
  }
  let under = place(faults, 1);
  // And on the second line the least powerful of those that did not sign.
  while (!fits(under)) {
    faults.pop();
    under = place(faults, 1);
  }
  return [...top, ...under];
});

const signedCount = computed(() => nodes.value.filter((n) => n.signed).length);
const signedPower = computed(() => nodes.value.reduce((sum, n) => sum + (n.signed ? n.share : 0), 0));
// Whether a block has been read, which is what says who signed.
const read = computed(() => nodes.value.some((n) => n.signed || n.missed));
const number = new Intl.NumberFormat('en-US');
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const f = (n: number) => n.toFixed(1);
const tileTell = (tile: Tile) => {
  const line = nodes.value;
  const said = [
    `Block ${number.format(Number(tile.height))}`,
    `proposed by ${tile.at === undefined ? 'an unknown validator' : line[tile.at].moniker}`,
  ];
  // How many signed is in the block itself; how much power that is needs the active set.
  if (tile.signers) {
    const power = line.length ? `, ${percent(tile.signed)} of voting power` : '';
    said.push(`${tile.signers} validator${tile.signers === 1 ? '' : 's'} signed it${power}`);
  }
  said.push(`${tile.txs} transaction${tile.txs === 1 ? '' : 's'}`);
  return said.join(' · ');
};
const tell = computed(() => {
  const tiles = stream.value;
  if (!tiles.length) return `No block has been read from this ${edition.noun} yet.`;
  const who = [...new Set(tiles.map((t) => (t.at === undefined ? '' : nodes.value[t.at].moniker)))].filter(Boolean);
  const latest = nodes.value.find((n) => n.proposer);
  const said = [`The last ${tiles.length} blocks, the oldest first.`];
  if (who.length) said.push(`They were proposed by ${who.join(', ')}.`);
  // Else the ones that proposed them are not in the active set, or it is not read.
  else if (!nodes.value.length) said.push('The active set is not read yet.');
  if (read.value) {
    const power = `${percent(signedPower.value)} of voting power`;
    said.push(`${signedCount.value} of ${nodes.value.length} validators signed the latest, ${power}.`);
  }
  if (latest) said.push(`${latest.moniker} proposed the latest one.`);
  return said.join(' ');
});
</script>

<template>
  <svg class="relay" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="tell">
    <!-- The place the next block will take. -->
    <text class="relay-next" :x="f(LEFT + SHOWN * PITCH + SIDE / 2)" y="10" text-anchor="middle">NEXT</text>
    <rect class="relay-slot" :x="f(LEFT + SHOWN * PITCH)" :y="TOP" :width="SIDE" :height="SIDE" rx="10" />
    <circle class="relay-dot" :cx="f(LEFT + SHOWN * PITCH + SIDE / 2)" :cy="TOP + SIDE / 2" r="3" />

    <!-- Each logo is cut round to its badge. -->
    <defs>
      <template v-for="(tile, at) in stream" :key="`face-${tile.key}`">
        <clipPath v-if="tile.logo" :id="`${id}-face-${at}`">
          <circle :cx="f(tile.x + SIDE / 2)" :cy="FACE_Y" :r="FACE_R - 0.5" />
        </clipPath>
      </template>
    </defs>

    <!-- The stream, which starts again at the place of the next one each time a block arrives. -->
    <g :key="newest?.key" class="relay-run">
      <!-- A thread only where the active set has the validator that proposed the block. -->
      <template v-for="tile in stream" :key="`thread-${tile.key}`">
        <path
          v-if="tile.at !== undefined"
          class="relay-thread"
          :class="{ 'relay-thread--new': tile === newest }"
          :style="{ '--tint': tile.tint }"
          :d="thread(tile)"
        />
      </template>
      <template v-for="(tile, at) in stream" :key="`link-${tile.key}`">
        <line
          v-if="at"
          class="relay-link"
          :x1="f(stream[at - 1].x + SIDE + 3)"
          :x2="f(tile.x - 3)"
          :y1="TOP + SIDE / 2"
          :y2="TOP + SIDE / 2"
        />
        <circle
          v-if="at"
          class="relay-link-dot"
          :cx="f(tile.x - (PITCH - SIDE) / 2)"
          :cy="TOP + SIDE / 2"
          r="1.3"
        />
      </template>
      <g v-for="(tile, at) in stream" :key="tile.key" :style="{ '--tint': tile.tint }">
        <rect
          class="relay-tile"
          :class="{ 'relay-tile--new': tile === newest, 'relay-tile--unknown': tile.at === undefined }"
          :x="f(tile.x)"
          :y="TOP"
          :width="SIDE"
          :height="SIDE"
          rx="10"
        >
          <title>{{ tileTell(tile) }}</title>
        </rect>
        <!-- The proposer's logo, in the badge the explorer gives it everywhere, or its initials where it has none. -->
        <template v-if="tile.at !== undefined">
          <circle
            class="relay-face"
            :class="{ 'is-logo': !!tile.logo }"
            :cx="f(tile.x + SIDE / 2)"
            :cy="FACE_Y"
            :r="FACE_R"
          />
          <image
            v-if="tile.logo"
            class="relay-logo"
            :href="tile.logo"
            :x="f(tile.x + SIDE / 2 - FACE_R + PAD)"
            :y="FACE_Y - FACE_R + PAD"
            :width="2 * (FACE_R - PAD)"
            :height="2 * (FACE_R - PAD)"
            preserveAspectRatio="xMidYMid meet"
            :clip-path="`url(#${id}-face-${at})`"
            @error="broken.add(tile.logo)"
          />
          <text v-else class="relay-mark" :x="f(tile.x + SIDE / 2)" :y="FACE_Y + 4">{{ tile.mark }}</text>
        </template>
        <text v-else class="relay-mark relay-mark--unknown" :x="f(tile.x + SIDE / 2)" :y="FACE_Y + 4.5">?</text>
        <!-- How much of the set signed it, along the foot of the tile. -->
        <rect class="relay-sign" :x="f(tile.x + 7)" :y="SIGN_Y" width="26" height="3" rx="1.5" />
        <rect
          class="relay-sign-fill"
          :class="tile.signed > 0.999 ? 'is-full' : 'is-part'"
          :x="f(tile.x + 7)"
          :y="SIGN_Y"
          :width="f(26 * tile.signed)"
          height="3"
          rx="1.5"
        />
      </g>
    </g>

    <!-- The active set, the most powerful first. -->
    <line class="relay-base" :x1="FROM - 6" :x2="TILL + 6" :y1="BASE" :y2="BASE" />
    <line
      v-for="o in nodes"
      :key="`stem-${o.address}`"
      class="relay-stem"
      :x1="f(o.x)"
      :x2="f(o.x)"
      :y1="BASE"
      :y2="f(o.y)"
    />
    <template v-for="o in drawn" :key="o.address">
      <circle
        class="relay-node"
        :class="{
          'relay-node--proposer': o.proposer,
          'relay-node--miss': o.missed,
          'relay-node--tied': o.tied && !o.proposer,
        }"
        :style="{ '--tint': o.tint }"
        :cx="f(o.x)"
        :cy="f(o.y)"
        :r="f(o.r)"
      >
        <!-- Nothing is said of signing until a block is read. -->
        <title
          >{{ o.moniker }} · {{ percent(o.share) }} of voting power<template v-if="o.proposer">
            · proposed the latest block</template
          ><template v-else-if="o.signed">
            · signed it</template
          ><template v-else-if="o.missed">
            · did not sign it</template
          ></title
        >
      </circle>
      <path v-if="o.missed" class="relay-cross" :d="cross(o.x, o.y, o.r * 0.8)" />
    </template>
    <circle
      v-if="proposer"
      :key="`ping-${newest?.key}`"
      class="relay-ping"
      :cx="f(proposer.x)"
      :cy="f(proposer.y)"
      :r="f(proposer.r)"
    />
    <g v-for="name in names" :key="`${name.row}-${name.i}`">
      <line
        class="relay-leader"
        :x1="f(nodes[name.i].x)"
        :y1="BASE + 2"
        :x2="f(name.at)"
        :y2="name.row * NAME_STEP + NAME_Y - 9"
      />
      <!-- The cross before a name, at the height of its letters. -->
      <path v-if="name.miss" class="relay-cross" :d="cross(crossAt(name), name.row * NAME_STEP + NAME_Y - 4, 3)" />
      <text class="relay-name" :x="f(textAt(name))" :y="name.row * NAME_STEP + NAME_Y">{{
        nodes[name.i].label
      }}</text>
    </g>
  </svg>
</template>
