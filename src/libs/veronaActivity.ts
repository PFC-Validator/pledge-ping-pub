// Derive metrics from committed ABCI events, never tentative transactions.
type Attribute = { key: string; value: string };
type ChainEvent = { type: string; attributes: Attribute[] };
export type Row = {
  hash: string;
  height: number;
  index: number;
  code: string;
  blockTime: string;
  result?: string;
  veronaEvents?: string;
};
type Registration = { address: string; creator: string; auth: string; code: string; sponsor?: string };
type Fee = { sponsor: string; user: string; amount: bigint };
export type Packet = {
  channel: string;
  remote: string;
  seq: string;
  kind: string;
  relayer: string;
  amount: string;
  denom: string;
  time: number;
  hash: string;
  seconds?: number;
};
export type Activity = {
  hash: string;
  height: number;
  time: number;
  day: string;
  accounts: string[];
  registrations: Registration[];
  fees: Fee[];
  grants: { sponsor: string; user: string }[];
  contracts: string[];
  packets: Packet[];
  success: boolean;
};
export const peers: Record<string, [string, string]> = {
  'channel-1': ['osmosis-1', 'channel-89321'],
  'channel-2': ['noble-1', 'channel-113'],
  'channel-3': ['axelar-dojo-1', 'channel-161'],
  'channel-4': ['injective-1', 'channel-387'],
  'channel-5': ['kyve-1', 'channel-7'],
  'channel-8': ['quicksilver-2', 'channel-229'],
  'channel-9': ['elys-1', 'channel-8'],
  'channel-15': ['coreum-mainnet-1', 'channel-32'],
};
const address = (s: string) => /^xion1[a-z0-9]{38,58}$/.test(s);
function authName(raw: string) {
  try {
    const keys = Object.keys(JSON.parse(raw));
    return keys.length === 1 ? keys[0] : '';
  } catch {
    return '';
  }
}
function token(a: Record<string, string>) {
  try {
    const json = a.packet_data_hex
      ? new TextDecoder().decode(Uint8Array.from(a.packet_data_hex.match(/../g) || [], (s) => parseInt(s, 16)))
      : a.packet_data;
    const p = json ? JSON.parse(json) : a;
    if (typeof p.denom === 'string' && typeof p.amount === 'string' && /^\d{1,78}$/.test(p.amount))
      return { denom: p.denom, amount: p.amount };
  } catch {
    /* A non-ICS20 payload still has a packet sequence. */
  }
  return { denom: '', amount: '' };
}

export function activity(row: Row): Activity {
  const time = Date.parse(row.blockTime);
  const events: ChainEvent[] = row.veronaEvents
    ? JSON.parse(row.veronaEvents)
    : JSON.parse(row.result || '{}').events;
  if (
    !Array.isArray(events) ||
    !Number.isFinite(time) ||
    !Number.isSafeInteger(row.height) ||
    !/^[A-Fa-f0-9]{64}$/.test(row.hash)
  )
    throw Error('Invalid transaction history');
  const data = events.map((e) => ({
    kind: e.type,
    a: Object.fromEntries(e.attributes.map((x) => [x.key, x.value])) as Record<string, string>,
  }));
  const accounts = new Set<string>(),
    auth = new Map<string, string>(),
    senders = new Map<string, string>();
  const tx: Activity = {
    hash: row.hash,
    height: row.height,
    time,
    day: new Date(time).toISOString().slice(0, 10),
    accounts: [],
    fees: [],
    registrations: [],
    grants: [],
    contracts: [],
    packets: [],
    success: row.code === '0',
  };
  for (const { kind, a } of data) {
    if (kind === 'message' && a.action && address(a.sender)) {
      accounts.add(a.sender);
      if (a.action?.startsWith('/ibc.core.channel.') && a.msg_index != null) senders.set(a.msg_index, a.sender);
    }
    if (kind === 'tx' && a.acc_seq) {
      const signer = a.acc_seq.split('/')[0];
      if (address(signer)) accounts.add(signer);
    }
    if (kind === 'wasm-create_abstract_account')
      auth.set(a.contract_address || a._contract_address, a.authenticator_kind || authName(a.authenticator));
    if (kind === 'set_feegrant' && tx.success && address(a.grantee) && address(a.granter))
      tx.grants.push({ sponsor: a.granter, user: a.grantee });
  }
  // Ante fees can be committed even if execution fails. Count each charged fee once.
  const use = data.find((e) => e.kind === 'use_feegrant')?.a;
  const fee = data.find((e) => e.kind === 'tx' && e.a.fee_payer && e.a.fee)?.a;
  if (use && fee && fee.fee_payer === use.granter && address(use.granter) && address(use.grantee)) {
    const micro = fee.fee.split(',').find((c) => /^\d+uxion$/.test(c));
    tx.fees.push({ user: use.grantee, sponsor: use.granter, amount: micro ? BigInt(micro.slice(0, -5)) : 0n });
  }
  tx.accounts = [...accounts];
  if (!tx.success) return tx;
  for (const { kind, a } of data) {
    if (kind === 'abstractaccount.v1.EventAccountRegistered') {
      const addr = a.contract_addr?.replaceAll('"', '');
      if (address(addr))
        tx.registrations.push({
          address: addr,
          creator: a.creator?.replaceAll('"', ''),
          code: a.code_id?.replaceAll('"', ''),
          auth: auth.get(addr) || 'Unknown',
          sponsor: tx.grants.find((g) => g.user === addr)?.sponsor,
        });
    }
    if (kind === 'execute' && address(a._contract_address)) tx.contracts.push(a._contract_address);
    if (
      !['send_packet', 'recv_packet', 'acknowledge_packet', 'timeout_packet'].includes(kind) ||
      a.packet_src_port !== 'transfer' ||
      a.packet_dst_port !== 'transfer'
    )
      continue;
    const inbound = kind === 'recv_packet';
    const channel = inbound ? a.packet_dst_channel : a.packet_src_channel,
      remote = inbound ? a.packet_src_channel : a.packet_dst_channel;
    if (![channel, remote].every((x) => /^channel-\d+$/.test(x)) || !/^\d+$/.test(a.packet_sequence)) continue;
    tx.packets.push({
      channel,
      remote,
      seq: a.packet_sequence,
      kind,
      relayer: senders.get(a.msg_index) || '',
      time,
      hash: row.hash,
      ...token(a),
    });
  }
  return tx;
}

export function summarize(rows: Activity[]) {
  const days = new Map<
    string,
    { txs: number; active: Set<string>; newAccounts: number; sponsored: number; spent: bigint }
  >();
  const sponsors = new Map<string, { paid: number; spent: bigint; users: Set<string>; grants: Set<string> }>();
  function sponsor(key: string) {
    if (!sponsors.has(key)) sponsors.set(key, { paid: 0, spent: 0n, users: new Set(), grants: new Set() });
    return sponsors.get(key)!;
  }
  const contracts = new Map<string, number>(),
    active = new Map<string, Set<string>>();
  for (const tx of rows) {
    if (!days.has(tx.day))
      days.set(tx.day, { txs: 0, active: new Set(), newAccounts: 0, sponsored: 0, spent: 0n });
    const d = days.get(tx.day)!;
    d.txs++;
    d.newAccounts += tx.registrations.length;
    for (const a of tx.accounts) {
      d.active.add(a);
      if (!active.has(a)) active.set(a, new Set());
      active.get(a)!.add(tx.day);
    }
    for (const c of tx.contracts) contracts.set(c, (contracts.get(c) || 0) + 1);
    for (const g of tx.grants) sponsor(g.sponsor).grants.add(g.user);
    for (const f of tx.fees) {
      const s = sponsor(f.sponsor);
      s.paid++;
      s.users.add(f.user);
      s.spent += f.amount;
      d.spent += f.amount;
      d.sponsored++;
    }
  }
  const packets = rows.flatMap((t) => t.packets).map((p) => ({ ...p }));
  const id = (p: Packet) => [p.channel, p.remote, p.seq].join('/');
  const sends = new Map(packets.filter((p) => p.kind === 'send_packet').map((p) => [id(p), p]));
  for (const p of packets) {
    const sent = sends.get(id(p));
    if (sent && p.kind === 'acknowledge_packet' && p.time >= sent.time) p.seconds = (p.time - sent.time) / 1000;
  }
  const relayers = new Map<string, { count: number; acks: number; timeouts: number; received: number }>();
  for (const p of packets)
    if (p.relayer) {
      const r = relayers.get(p.relayer) || { count: 0, acks: 0, timeouts: 0, received: 0 };
      r.count++;
      if (p.kind === 'recv_packet') r.received++;
      if (p.kind === 'acknowledge_packet') r.acks++;
      if (p.kind === 'timeout_packet') r.timeouts++;
      relayers.set(p.relayer, r);
    }
  return {
    days: [...days],
    active: active.size,
    returning: [...active.values()].filter((s) => s.size > 1).length,
    sponsors: [...sponsors].sort((a, b) => b[1].paid - a[1].paid),
    contracts: [...contracts].sort((a, b) => b[1] - a[1]),
    registrations: rows.flatMap((t) =>
      t.registrations.map((r) => ({ ...r, hash: t.hash, day: t.day, height: t.height }))
    ),
    packets,
    relayers: [...relayers].sort((a, b) => b[1].count - a[1].count),
  };
}

export function concentration(input: { key: string; power: number }[]) {
  const sorted = [...input].sort((a, b) => b.power - a.power);
  const total = sorted.reduce((s, v) => s + v.power, 0);
  if (
    !Number.isSafeInteger(total) ||
    !total ||
    sorted.some((v) => v.power <= 0 || !Number.isSafeInteger(v.power)) ||
    new Set(sorted.map((v) => v.key)).size !== sorted.length
  )
    throw Error('Invalid voting power');
  let cumulative = 0;
  const rows = sorted.map((v) => ({ ...v, share: v.power / total, cumulative: (cumulative += v.power) / total }));
  return {
    rows,
    third: rows.findIndex((v) => v.cumulative >= 1 / 3) + 1,
    quorum: rows.findIndex((v) => v.cumulative > 2 / 3) + 1,
    effective: 1 / rows.reduce((s, v) => s + v.share ** 2, 0),
    gini: rows.reduce((s, v, i) => s + (rows.length - 2 * i - 1) * v.share, 0) / rows.length,
  };
}
