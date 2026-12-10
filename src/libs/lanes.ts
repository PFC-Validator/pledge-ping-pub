// The Pledge lanes are three rehearsals of one chain. They share a chain-id and an account format, and differ in
// what software runs and which endpoints serve them. The chain configs under chains/ name them `pledge-1` to
// `pledge-3`; this table gives each the version, tag and role the shell shows, and the tint it lays over the page.
export interface Lane {
  chainName: string;
  version: string;
  tag: string;
  // The lane in three words, for the comparison table.
  rehearsal: string;
  role: string;
  consensus: string;
  tint: 'v1' | 'v2' | 'v3';
  // A staged lane is announced before it has endpoints. Until it answers, the rail reads "Launch pending".
  staged?: boolean;
}

export const LANES: Lane[] = [
  {
    chainName: 'pledge-1',
    version: 'v1',
    tag: 'Baseline',
    rehearsal: 'The control',
    role:
      'The control. The seven-validator network kept on the v2.22.1 line, so the other lanes have something to be compared against.',
    consensus: 'Ed25519',
    tint: 'v1',
  },
  {
    chainName: 'pledge-2',
    version: 'v2',
    tag: 'Core upgrade',
    rehearsal: 'The upgrade candidate',
    role:
      'The upgrade candidate. The verified v1 cut on an independent seven-validator fork, ready for the v2.23 core upgrade rehearsal.',
    consensus: 'Ed25519',
    tint: 'v2',
  },
  {
    chainName: 'pledge-3',
    version: 'v3',
    tag: 'Hybrid consensus',
    rehearsal: 'Paired consensus',
    role: 'Starts from v2.23 state and activates paired Ed25519 and ML-DSA-65 consensus at a scheduled height.',
    consensus: 'Ed25519 + ML-DSA-65',
    tint: 'v3',
    staged: true,
  },
];

export function laneOf(chainName: string): Lane | undefined {
  return LANES.find((lane) => lane.chainName === chainName);
}

// A lane is shown as "Pledge v1 · Baseline". Any other chain keeps its own name.
export function chainTitle(chain: { chainName: string; prettyName: string }): string {
  const lane = laneOf(chain.chainName);
  return lane ? `Pledge ${lane.version}` : chain.prettyName || chain.chainName;
}

// A lane's whole name, "Pledge v2 · Core upgrade": the one the lineage page gives it, and the one it is added
// to Keplr under.
export function laneName(lane: Lane): string {
  return `Pledge ${lane.version} · ${lane.tag}`;
}

const number = new Intl.NumberFormat('en-US');

// Where the lanes part. Pledge's first block is one after the last Phoenix height, and Pledge v2 leaves the
// v1 line at its own first height.
export const LINEAGE = {
  phoenixFork: 24074915,
  v2Cut: 24076318,
};

// A span of time in the largest two units that matter: "21 h 26 m".
export function duration(ms: number): string {
  if (!ms || ms <= 0) return '';
  const seconds = Math.round(ms / 1000);
  if (seconds < 90) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes} m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 36) return restMinutes ? `${hours} h ${restMinutes} m` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}

// The text beside a lane's name: its head when it is live, otherwise why it is not.
export function laneStatus(lane: { live: boolean; staged?: boolean; reading?: { height: string } }): string {
  if (lane.live) return number.format(Number(lane.reading?.height || 0));
  return lane.staged ? 'Launch pending' : 'Unreachable';
}

// The LED beside a lane's name. A live one is the default LED.
export function laneLed(lane: { live: boolean; staged?: boolean }): string {
  if (lane.live) return '';
  return lane.staged ? 'led--idle' : 'led--danger';
}
