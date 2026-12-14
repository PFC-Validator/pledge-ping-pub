// Terra and its Pledge forks share the DAO DAO v2.7 deployment. The factory
// also creates token DAOs, and some CW4 voters were deployed without it.
export const factory = 'terra1hm8w8474vq46fj4na9cjaud2ruzddhc0xttu87tg8s667ncsnhtq3l04mj';
export const votingCode = '3604';
const contract = /^terra1[a-z0-9]{58}$/;

export interface Core {
  config: { name: string };
  version: { contract: string };
  pause_info: { unpaused?: object; paused?: object };
  voting_module: string;
  proposal_modules: { address: string; prefix: string; status: string }[];
}

export interface Member { addr: string; weight: number }
interface Proposal { title: string; start_height: number; status: string }
export interface Motion extends Proposal { module: string; id: string }
export interface Multisig {
  address: string;
  name: string;
  voting: string;
  modules: Core['proposal_modules'];
  group?: string;
  members?: Member[];
  state: 'Operational' | 'Paused' | 'No voters' | 'No modules' | 'Unknown';
  latest?: Motion;
  partial: boolean;
}

export function statusOf(core: Core, members?: Member[]): Multisig['state'] {
  if (core.pause_info?.paused) return 'Paused';
  if (!core.proposal_modules.some((mod) => mod.status === 'enabled')) return 'No modules';
  if (!core.pause_info?.unpaused || !members) return 'Unknown';
  return members.some((m) => m.weight > 0) ? 'Operational' : 'No voters';
}

// Limit requests to the chain even when there are many contracts.
async function each<T>(items: T[], work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(5, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

export function daoClient(endpoint: string, signal: AbortSignal) {
  const root = endpoint.replace(/\/$/, '') + '/cosmwasm/wasm/v1/';
  async function read<T>(path: string): Promise<T> {
    signal.throwIfAborted();
    const res = await fetch(root + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
    if (!res.ok) throw Error('Query unavailable');
    return res.json();
  }
  async function query<T>(address: string, msg: object) {
    if (!contract.test(address)) throw Error('Invalid contract');
    const encoded = encodeURIComponent(btoa(JSON.stringify(msg)));
    const { data } = await read<{ data: T }>(`contract/${address}/smart/${encoded}`);
    if (data == null) throw Error('Missing query result');
    return data;
  }

  return { query, read };
}

// Keep both discovery and any per-row follow-up reads bounded. Surface a partial
// directory when the API has more candidates than the browser can process.
const maxCandidates = 500;
export async function readDirectory(endpoint: string, signal: AbortSignal, onRow: (row: Multisig) => void | Promise<void>) {
  const { query, read } = daoClient(endpoint, signal);
  async function list(path: string, field: 'contracts' | 'contract_addresses', into: Set<string>) {
    const seen = new Set<string>();
    let key = '';
    do {
      const page = await read<{ contracts?: string[]; contract_addresses?: string[]; pagination?: { next_key?: string } }>(
        path + '?pagination.limit=100' + (key ? '&pagination.key=' + encodeURIComponent(key) : '')
      );
      const addresses = page[field];
      if (!Array.isArray(addresses)) throw Error('Missing contracts');
      if (addresses.length > 100) throw Error('Directory page too large');
      for (const addr of addresses) {
        if (into.size >= maxCandidates) throw Error('Directory limit reached');
        into.add(addr);
      }
      key = page.pagination?.next_key || '';
      if (seen.has(key) || seen.size >= maxCandidates) throw Error('Invalid directory pagination');
      seen.add(key);
    } while (key);
  }

  async function membership(group: string) {
    const all: Member[] = [];
    const seen = new Set<string>();
    // CW4 may cap the page below the requested size. Stop only on an empty page.
    let start_after: string | undefined;
    for (;;) {
      const { members } = await query<{ members: Member[] }>(group, { list_members: { limit: 30, start_after } });
      if (!Array.isArray(members)) throw Error('Invalid members');
      if (!members.length) return all.sort((a, b) => b.weight - a.weight);
      for (const member of members) {
        if (!/^terra1[a-z0-9]+$/.test(member.addr) || seen.has(member.addr) ||
            !Number.isSafeInteger(member.weight) || member.weight < 0) throw Error('Invalid member');
        all.push(member);
        seen.add(member.addr);
        start_after = member.addr;
      }
    }
  }

  const cores = new Set<string>();
  const voters = new Set<string>();
  const discovery = await Promise.allSettled([
    list(`contracts/creator/${factory}`, 'contract_addresses', cores),
    list(`code/${votingCode}/contracts`, 'contracts', voters),
  ]);
  let missing = discovery.filter((r) => r.status === 'rejected').length;
  await each([...voters], async (voter) => {
    try {
      const address = await query<string>(voter, { dao: {} });
      if (cores.size >= maxCandidates && !cores.has(address)) missing++;
      else cores.add(address);
    } catch { missing++; }
  });

  await each([...cores], async (address) => {
    signal.throwIfAborted();
    try {
      const core = await query<Core>(address, { dump_state: {} });
      if (core.version?.contract !== 'crates.io:dao-dao-core') return;
      // Trust the current module on the core, even if a previous module still points to it.
      const voting = core.voting_module;
      const { info } = await query<{ info: { contract: string } }>(voting, { info: {} });
      if (info.contract !== 'crates.io:dao-voting-cw4') return;
      const row: Multisig = {
        name: core.config.name, address, voting, modules: core.proposal_modules.filter((m) => m.status === 'enabled'), state: 'Unknown', partial: false,
      };
      try {
        row.group = await query<string>(voting, { group_contract: {} });
        row.members = await membership(row.group);
      } catch { /* Keep known DAOs visible during a group query outage. */ }
      row.state = statusOf(core, row.members);
      for (const mod of row.modules) {
        try {
          const { proposals } = await query<{ proposals: { id: number; proposal: Proposal }[] }>(
            mod.address, { reverse_proposals: { limit: 1 } }
          );
          const newest = proposals[0];
          if (newest && (!row.latest || newest.proposal.start_height > row.latest.start_height)) {
            const { start_height, title, status } = newest.proposal;
            row.latest = { module: mod.address, id: mod.prefix + newest.id, title, start_height, status };
          }
        } catch { row.partial = true; }
      }
      if (!signal.aborted) await onRow(row);
    } catch { missing++; }
  });
  signal.throwIfAborted();
  return missing;
}
