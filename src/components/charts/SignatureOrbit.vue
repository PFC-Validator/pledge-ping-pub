<script setup lang="ts">
import { computed } from 'vue';
import { useBaseStore } from '@/stores/useBaseStore';
import { useStakingStore } from '@/stores/useStakingStore';
import { consensusAddress } from '@/libs/validators';
import { isCommit } from '@/libs/misc';
import type { Validator } from '@/types';

// One node per validator of the active set, sized by voting power, on tilted orbits. A filled node signed the
// latest block, an ember one proposed it, and a dashed one did not sign.

interface Node {
  address: string;
  moniker: string;
  label: string;
  share: number;
  x: number;
  y: number;
  r: number;
  signed: boolean;
  proposer: boolean;
}

const W = 420;
const H = 256;
const CX = 210;
const CY = 128;
const TILT = -0.2;
const RY = 78;
const RX = 157;

const base = useBaseStore();
const staking = useStakingStore();

const activeSet = computed(() => staking.validators.filter((v) => v.status === 'BOND_STATUS_BONDED'));

const nodes = computed<Node[]>(() => {
  const set = activeSet.value;
  const total = set.reduce((sum, v) => sum + Number(v.tokens || 0), 0);
  const block = base.latest?.block;
  const signed = new Set(
    (block?.last_commit?.signatures || [])
      .filter((s) => isCommit(s.block_id_flag))
      .map((s) => s.validator_address),
  );
  const proposer = block?.header?.proposer_address;
  const cos = Math.cos(TILT);
  const sin = Math.sin(TILT);

  return set
    .map((v, i) => {
      const address = consensusAddress(v);
      const share = total ? Number(v.tokens || 0) / total : 0;
      const a = (i * Math.PI * 2) / Math.max(set.length, 1) - 0.75;
      const ex = RX * Math.cos(a);
      const ey = RY * Math.sin(a);
      return {
        address,
        moniker: v.description?.moniker || address,
        label: shortName(v),
        share,
        x: CX + ex * cos - ey * sin,
        y: CY + ex * sin + ey * cos,
        r: Math.min(14, 4 + Math.sqrt(share) * 18),
        signed: signed.has(address),
        proposer: proposer === address,
      };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
});

// The name beside a node: the first word, kept short, so labels stay clear of each other.
function shortName(v: Validator): string {
  const moniker = (v.description?.moniker || '').trim();
  if (!moniker) return v.operator_address.slice(-6);
  const first = moniker.split(/\s+/)[0];
  return first.length > 14 ? `${first.slice(0, 12)}…` : first;
}

type Anchor = [anchor: 'start' | 'middle' | 'end', x: number, y: number];

// A label sits beside its node, or above or below it: whichever is clear of the frame, of every node and of the
// labels placed before it. With no clear place it falls back to its first choice.
function labels(list: Node[]) {
  const taken: { l: number; t: number; r: number; b: number }[] = [];
  const boxes = list.map((o) => ({ l: o.x - o.r - 3, t: o.y - o.r - 3, r: o.x + o.r + 3, b: o.y + o.r + 3 }));
  const hit = (p: { l: number; t: number; r: number; b: number }, q: { l: number; t: number; r: number; b: number }) =>
    p.l < q.r && p.r > q.l && p.t < q.b && p.b > q.t;
  return list.map((o, i) => {
    const dx = o.x - CX;
    const dy = o.y - CY;
    const w = o.label.length * 6.7;
    const side = dx >= 0 ? 1 : -1;
    const up = dy < 0;
    const horiz: Anchor = [side > 0 ? 'start' : 'end', o.x + side * (o.r + 7), o.y + 4];
    const vert: Anchor = ['middle', o.x, o.y + (up ? -(o.r + 8) : o.r + 15)];
    const cands: Anchor[] =
      Math.abs(dx) < 40 ? [vert, horiz] : [horiz, vert];
    cands.push(['middle', o.x, o.y + (up ? o.r + 15 : -(o.r + 8))], [side > 0 ? 'end' : 'start', o.x - side * (o.r + 7), o.y + 4]);
    let pick = cands[0];
    for (const cd of cands) {
      const l = cd[0] === 'start' ? cd[1] - 6 : cd[0] === 'end' ? cd[1] - w - 6 : cd[1] - w / 2 - 6;
      const rect = { l, t: cd[2] - 10, r: l + w + 12, b: cd[2] + 4 };
      if (
        rect.l < 8 ||
        rect.r > W - 8 ||
        rect.t < 8 ||
        rect.b > H - 4 ||
        taken.some((q) => hit(rect, q)) ||
        boxes.some((q, j) => j !== i && hit(rect, q))
      ) {
        continue;
      }
      pick = cd;
      taken.push(rect);
      break;
    }
    return pick;
  });
}

const placed = computed(() => labels(nodes.value));

const signedCount = computed(() => nodes.value.filter((n) => n.signed).length);
const proposerName = computed(() => nodes.value.find((n) => n.proposer)?.moniker || 'an unknown validator');

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const f = (n: number) => n.toFixed(1);
const number = new Intl.NumberFormat('en-US');
</script>

<template>
  <svg
    class="orbit"
    :viewBox="`0 0 ${W} ${H}`"
    role="img"
    :aria-label="`Signatures on block ${number.format(Number(base.latest?.block?.header?.height || 0))}: ${signedCount} of ${nodes.length}. Proposer ${proposerName}.`"
  >
    <defs>
      <pattern id="orb-dots" width="13" height="13" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r="0.7" fill="hsl(var(--orb-dot))" />
      </pattern>
    </defs>
    <rect x="14" y="16" width="392" height="224" fill="url(#orb-dots)" />
    <g :transform="`rotate(${f((TILT * 180) / Math.PI)} ${CX} ${CY})`">
      <ellipse class="orb-r1" :cx="CX" :cy="CY" rx="189" ry="94" stroke-dasharray="2 6" />
      <ellipse class="orb-r2" :cx="CX" :cy="CY" rx="157" ry="78" />
      <ellipse class="orb-r3" :cx="CX" :cy="CY" rx="114" ry="56" />
      <ellipse class="orb-r4" :cx="CX" :cy="CY" rx="81" ry="41" stroke-dasharray="2 6" />
      <ellipse class="orb-r5" :cx="CX" :cy="CY" rx="14" ry="14" />
    </g>
    <template v-for="(o, i) in nodes" :key="o.address">
      <line
        class="orb-line"
        :class="{ 'is-p': o.proposer }"
        :x1="f(o.x)"
        :y1="f(o.y)"
        :x2="CX"
        :y2="CY"
      />
      <circle
        class="orb-node"
        :class="{ 'is-p': o.proposer, 'is-ok': o.signed, 'is-miss': !o.signed }"
        :cx="f(o.x)"
        :cy="f(o.y)"
        :r="f(o.r)"
      >
        <title
          >{{ o.moniker }} · {{ percent(o.share) }} of voting power ·
          {{ o.proposer ? 'proposed this block' : o.signed ? 'signed' : 'did not sign' }}</title
        >
      </circle>
      <circle class="orb-core" :cx="f(o.x)" :cy="f(o.y)" r="2.4" />
    </template>
    <circle class="orb-r5" :cx="CX" :cy="CY" r="13" />
    <circle class="orb-center" :cx="CX" :cy="CY" r="5" />
    <template v-for="(o, i) in nodes" :key="`label-${o.address}`">
      <text
        class="orb-label"
        :x="f(placed[i][1])"
        :y="f(placed[i][2])"
        :text-anchor="placed[i][0]"
      >
        {{ o.label }}
      </text>
    </template>
  </svg>
</template>
