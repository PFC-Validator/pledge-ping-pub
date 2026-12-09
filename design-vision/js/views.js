/* Screens for the Pledge Explorer prototype. Each view takes the app state and returns HTML. */
window.PX = window.PX || {};
(function () {
  'use strict';
  const D = PX.data, U = PX.ui;
  const esc = U.esc, n = U.n, icon = U.icon, VS = D.validators, L = D.laneById, P = D.params;
  const JOIN = 'https://join.pledge.pfc.zone';

  const path = (S, rest) => '#/' + S.lane.slug + (rest ? '/' + rest : '');
  const idLink = (href, text) => '<a class="id" href="' + href + '">' + esc(text) + '</a>';
  const shortAddr = (a) => a.slice(0, 10) + '…' + a.slice(-4);
  /* With a real wallet connected, account figures are still samples until the build reads them from the RPC. */
  const sample = (S) => (S.k.real ? U.chip('warn', 'Sample figures') : '');

  function pagehead(inner, sub, actions) {
    return '<div class="pagehead"><div class="pagehead-main">' + inner + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
  }

  const backTo = (S, label, rest) => U.btn(label, { href: path(S, rest), icon: 'left', cls: 'btn--quiet btn--sm' });

  function keplrCta(S, o) {
    o = o || {};
    const l = S.lane, k = S.k;
    if (l.status !== 'live') return U.btn('Add ' + l.name + ' to Keplr', { disabled: true, title: 'No public RPC yet' });
    if (!k.installed) return U.btn('Connect Keplr', { act: 'keplr', icon: 'wallet', cls: o.primary ? 'btn--primary' : '' });
    if (!k.added) return U.btn(k.real ? 'Connect Keplr' : 'Add ' + l.name + ' to Keplr', { act: 'keplr-add', icon: 'wallet', cls: 'btn--primary' });
    if (!k.address) return U.btn('Connect Keplr', { act: 'keplr-connect', icon: 'wallet', cls: o.primary ? 'btn--primary' : '' });
    return o.hideWhenConnected ? '' : U.btn('View account', { href: path(S, 'account'), icon: 'wallet' });
  }

  // Lane safety: Keplr keeps one network per chain-id, and every lane shares one.
  function laneBanner(S) {
    const k = S.k, l = S.lane;
    if (!k.address || k.added === l.id) return '';
    const a = L[k.added];
    return '<div class="banner" role="status">' + icon('alert') + '<div class="banner-body"><strong>' + (a ? 'Keplr holds ' + esc(a.name) + ', not ' + esc(l.name) + '.' : 'Check which Pledge lane Keplr holds.') + '</strong>'
      + '<p>' + (a ? 'All Pledge lanes share chain-id <span class="mono">' + D.CHAIN_ID + '</span>, and Keplr keeps one network per chain-id.' : 'Keplr does not share the RPC address it stores, and its Pledge entry does not carry a lane name, so the explorer cannot see which lane it points to.')
      + ' Anything you sign here is broadcast to ' + esc(l.name) + ' at <span class="mono">' + esc(U.host(l.rpc[0].url)) + '</span>' + (a ? ', while Keplr shows ' + esc(a.name) + ' balances' : '') + '. To align them, '
      + (a ? 'switch Keplr to ' + esc(l.name) + ' from the wallet menu.' : 'check the RPC address in Keplr (Settings, then Networks), then add ' + esc(l.name) + ' here.') + '</p></div>'
      + U.btn('Review', { act: 'keplr', cls: 'btn--sm' }) + '</div>';
  }

  function blocksTable(S, count) {
    const l = S.lane, rows = S.sim.recent[l.id].slice(0, count);
    return '<table class="tbl"><thead><tr><th scope="col">Height</th><th scope="col">Age</th><th scope="col">Proposer</th><th scope="col" class="r">Txs</th><th scope="col" class="r">Signatures</th></tr></thead><tbody>'
      + rows.map((b) => {
        const p = VS[b.proposer - 1], tx = S.txsAt(l.id, b.height).length;
        return '<tr><td>' + idLink(path(S, 'blocks/' + b.height), n(b.height)) + '</td>'
          + '<td class="muted"><time data-age="' + b.time + '">' + U.ago(S.now - b.time) + '</time></td>'
          + '<td>' + U.who(p, '', path(S, 'staking/' + p.rank)) + '</td>'
          + '<td class="r num">' + (tx ? tx : '<span class="dim">0</span>') + '</td>'
          + '<td class="r num">' + (b.missRank ? '<span class="t-warn">' + b.signatures + ' / ' + VS.length + '</span>' : b.signatures + ' / ' + VS.length) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function txTable(S, rows) {
    return '<table class="tbl"><thead><tr><th scope="col">Height</th><th scope="col">Hash</th><th scope="col">Message</th><th scope="col">Signer</th><th scope="col" class="r">Fee</th><th scope="col">Result</th></tr></thead><tbody>'
      + rows.map((t) => {
        const a = U.addr(t.signer);
        return '<tr><td>' + idLink(path(S, 'blocks/' + t.height), n(t.height)) + '</td>'
          + '<td>' + idLink(path(S, 'transactions/' + t.hash), t.hash.slice(0, 12) + '…') + '</td>'
          + '<td><span class="chip">' + esc(t.type) + '</span> <span class="dim"> ' + esc(t.to) + '</span></td>'
          + '<td>' + idLink(path(S, 'account/' + a), shortAddr(a)) + '</td>'
          + '<td class="r num">' + t.fee + ' LUNA</td>'
          + '<td>' + (t.ok ? U.status('live', 'Success') : U.status('danger', 'Failed')) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  /* ---------- lineage home ---------- */

  function drift(S) {
    const a = L.v1, b = L.v2, d = S.sim.heads.v1 - S.sim.heads.v2;
    return U.panel({ title: 'Lane drift', icon: 'pulse', body: U.kv([
      ['Head gap', '<span class="mono">' + n(d) + ' blocks</span>'],
      ['Time gap', 'about ' + U.dur(d * 5300)],
      ['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>'],
      ['Genesis', 'Shared by every lane'],
      ['App hash', 'Differs between lanes'],
      ['Active set', '7 validators on each live lane']
    ]) + '<p class="note">Both live lanes carry Phoenix application state forward from height ' + n(D.FORK) + '. Pledge v2 runs on Pledge v1’s line until ' + n(b.fork) + ', then follows its own.</p>' });
  }

  function compare() {
    const [a, b] = D.lanes;
    const row = (label, cells) => '<tr><th scope="row">' + esc(label) + '</th>' + cells.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
    const head = '<thead><tr><th scope="col"><span class="sr-only">Field</span></th><th scope="col"><a href="#/pledge-1">Pledge v1</a></th><th scope="col"><a href="#/pledge-2">Pledge v2</a></th><th scope="col"><a href="#/pledge-3">Pledge v3</a></th></tr></thead>';
    const body = '<tbody>'
      + row('Status', [U.status('live', 'Live'), U.status('live', 'Live'), U.status('idle', 'Launch pending')])
      + row('Rehearsal', ['The control', 'The upgrade candidate', 'Paired consensus'])
      + row('Release', ['<span class="mono">' + a.release + '</span>', '<span class="mono">' + b.release + '</span>', '<span class="mono">v3.0.0-dev</span>'])
      + row('Consensus', ['Ed25519', 'Ed25519', 'Ed25519 + ML-DSA-65'])
      + row('Height', ['<span class="mono" data-live="head:v1">' + n(a.height) + '</span>', '<span class="mono" data-live="head:v2">' + n(b.height) + '</span>', '<span class="dim">No blocks yet</span>'])
      + row('App hash', ['<span class="mono">' + esc(a.appHash.slice(0, 12)) + '…</span>', '<span class="mono">' + esc(b.appHash.slice(0, 12)) + '…</span>', '<span class="dim">None yet</span>'])
      + row('Public RPC', [U.host(a.rpc[0].url), U.host(b.rpc[0].url), 'Awaiting endpoints'].map((x) => '<span class="mono">' + esc(x) + '</span>'))
      + row('Upgrade target', ['None. This is the control.', esc(b.target), 'Paired consensus at a scheduled height'])
      + row('xLUNA module', ['<span class="dim">Not in v2.22.1</span>', '<a href="#/pledge-2/xluna">Arrives with v2.23</a>', '<a href="#/pledge-2/xluna">Carried from v2</a>'])
      + '</tbody>';
    return U.panel({ title: 'Compare lanes', icon: 'sliders', body: '<div class="tscroll"><table class="cmp">' + head + body + '</table></div>' });
  }

  function laneCard(S, l) {
    const live = l.status === 'live';
    const body = '<p class="muted">' + esc(l.role) + '</p>' + '<div class="gap"></div>' + U.kv([
      ['Release', '<span class="mono">' + esc(l.release) + '</span>'],
      ['Consensus', esc(l.consensus)],
      ['Height', live ? '<span class="mono" data-live="head:' + l.id + '">' + n(S.sim.heads[l.id]) + '</span>' : '<span class="dim">No blocks yet</span>'],
      ['Public RPC', live ? '<span class="mono">' + esc(U.host(l.rpc[0].url)) + '</span>' : '<span class="dim">Awaiting endpoints</span>'],
      ['Snapshot', l.snapshotUrl ? '<a href="' + l.snapshotUrl + '" target="_blank" rel="noopener noreferrer">' + esc(l.snapshot) + '</a>' : '<span class="dim">' + esc(l.snapshot) + '</span>']
    ]);
    const foot = '<div class="actions">' + U.btn('Open lane', live ? { href: '#/' + l.slug, cls: 'btn--primary', icon: 'arrow' } : { disabled: true, title: 'Public launch pending' })
      + (live ? U.btn('Add to Keplr', { act: 'keplr-add', data: 'data-lane="' + l.id + '"', icon: 'wallet' }) : U.btn('Add to Keplr', { disabled: true, title: 'No public RPC yet', icon: 'wallet' })) + '</div>'
      + '<span>' + (live ? 'Block time ' + U.f1(l.blockTime) + ' s · ' + l.peers + ' peers on the RPC node' : 'Peers, RPC and snapshot are published when the lane opens') + '</span>';
    return U.panel({ id: 'lane-' + l.id, title: l.name + ' · ' + l.tag, meta: live ? U.status('live', 'Live') : U.status('idle', 'Launch pending'), body, foot });
  }

  function links() {
    const items = [
      ['Join a network', 'Node setup, genesis, peers and snapshots', JOIN + '/'],
      ['Liquid staking', 'How xLUNA works, and what is still open', JOIN + '/liquid-staking/'],
      ['Network manifest', 'Image digests, endpoints and checksums', JOIN + '/network.json'],
      ['Chain source', 'Pledge branches v2.22.1, v2.23 and v3', 'https://github.com/PFC-Validator/pledge'],
      ['Explorer source', 'This explorer, as a Pledgeway fork of ping.pub', 'https://github.com/PFC-Validator/pledge-ping-pub']
    ];
    return U.panel({ title: 'Beyond the explorer', icon: 'book', flush: true, body: '<ul class="list">' + items.map((it) => '<li><a class="li pop-row" href="' + it[2] + '" target="_blank" rel="noopener noreferrer"><span class="li-main"><span class="li-title">' + it[0] + '</span><span class="li-sub">' + it[1] + '</span></span>' + icon('out') + '</a></li>').join('') + '</ul>' });
  }

  function lineage(S) {
    return pagehead('<h1 class="display">Pledge Explorer</h1>',
      'Live state of the three Pledge lanes, each read from its own public RPC. One Phoenix lineage, three upgrade rehearsals.',
      U.btn('Search', { act: 'search', icon: 'search' }) + U.btn('Open Pledge v1', { href: '#/pledge-1', cls: 'btn--primary', id: 'open-v1', icon: 'arrow' }))
      + '<div class="grid split">'
      + U.panel({ id: 'lineage', title: 'Phoenix lineage', icon: 'branch', meta: 'Block height', body: '<div class="lineage-scroll" data-frag="lineage">' + U.lineage(S.sim.heads) + '</div>', foot: '<span>Pledge v1 and v2 share one chain-id and one genesis. Each dot is a lane’s latest block.</span>' })
      + drift(S) + '</div>'
      + '<div class="grid">' + compare() + '</div>'
      + '<div class="grid g3">' + D.lanes.map((l) => laneCard(S, l)).join('') + '</div>'
      + '<div class="grid split">'
      + U.panel({ title: 'Search', icon: 'search', body: '<button type="button" class="input input--btn" data-act="search">Search a block height, transaction hash or address</button><p class="note">Search also matches validators and proposals. Press <span class="kbd">' + S.kbd + '</span> anywhere.</p>' })
      + links() + '</div>';
  }

  /* ---------- lane overview ---------- */

  function pending(S) {
    const l = S.lane;
    return pagehead('<h1>' + U.status('idle', l.name + ' · ' + l.tag) + '</h1>', esc(l.role))
      + '<div class="banner banner--info">' + icon('info') + '<div class="banner-body"><strong>Public launch pending.</strong><p>Awaiting public RPC, peers and a verified snapshot. Nothing on this page is live yet.</p></div></div>'
      + '<div class="grid g2">'
      + U.panel({ title: 'What is known', icon: 'info', body: U.kv([
        ['Release', '<span class="mono">' + l.release + '</span>'],
        ['Consensus', l.consensus],
        ['Builds on', 'Pledge v2.23 application state'],
        ['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>, shared until the lane opens'],
        ['Genesis', '<a href="' + JOIN + '/genesis.json" target="_blank" rel="noopener noreferrer">Shared genesis file</a>'],
        ['Source', '<a href="https://github.com/PFC-Validator/pledge/tree/v3" target="_blank" rel="noopener noreferrer">v3 branch</a>']
      ]) })
      + U.panel({ title: 'What the explorer needs', icon: 'radio', body: '<ul class="list list--bleed-c">'
        + [['Public RPC', 'At least one endpoint the browser may read'], ['Peers', 'Persistent peers for this lane’s own network'], ['Snapshot', 'A verified snapshot with a published receipt'], ['Signer roster', 'Paired Ed25519 and ML-DSA-65 keys at activation']].map((r) => '<li class="li"><span class="li-main"><span class="li-title">' + r[0] + '</span><span class="li-sub">' + r[1] + '</span></span>' + icon('clock') + '</li>').join('') + '</ul>' })
      + '</div>'
      + '<div class="grid">' + U.panel({ title: 'Until it opens', icon: 'branch', body: '<p class="muted">Compare the two live lanes while v3 is staged.</p><div class="gap"></div><div class="actions">' + U.btn('Compare lanes', { href: '#/', icon: 'arrow' }) + U.btn('Read the hybrid signer layout', { href: 'https://github.com/PFC-Validator/pledge/blob/v3/docs/hybrid-consensus.md', blank: true, icon: 'out' }) + '</div>' }) + '</div>';
  }

  function keplrRules(l) {
    return [
      ['One lane at a time', 'The three lanes share one chain-id, so Keplr keeps a single Pledge network.'],
      ['Signed on the lane you are viewing', 'Every review names ' + l.name + ' and the RPC it broadcasts to.'],
      ['Keys stay in Keplr', 'The explorer hands over the message. Keplr signs it in its own window.']
    ].map((r) => '<li class="li"><span class="li-main"><span class="li-title">' + r[0] + '</span><span class="li-sub li-sub--wrap">' + esc(r[1]) + '</span></span></li>').join('');
  }

  function overview(S) {
    const l = S.lane;
    if (l.status !== 'live') return pending(S);
    const b = S.sim.recent[l.id][0], head = b.height, ep = l.rpc[S.endpoint[l.id]], p = VS[b.proposer - 1];
    const tx = S.txsAt(l.id, head).length, k = S.k, mine = !!k.address, A = D.account;
    let out = pagehead('<h1>' + U.status('live', l.name + ' · ' + l.tag) + '</h1>', esc(l.role), keplrCta(S, { hideWhenConnected: true }))
      + laneBanner(S)
      + U.readout([
        ['Height', idLink(path(S, 'blocks/' + head), n(head)).replace('<a ', '<a data-live="head:' + l.id + '" '), 'lead'],
        ['Block time', U.f1(l.blockTime) + ' <small>s</small>'],
        ['Signatures', '<span data-frag="sig">' + b.signatures + '</span> <small>of ' + VS.length + '</small>'],
        ['Last block', '<time data-age="' + b.time + '">' + U.ago(S.now - b.time) + '</time>'],
        ['RPC endpoint ·\u00a0' + ep.ms + '\u00a0ms', '<button type="button" class="linklike" data-act="endpoint" title="Switch RPC endpoint">' + esc(U.host(ep.url)) + '</button>'],
        ['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>']
      ]);
    const latest = '<div class="two"><div>' + U.orbit(b) + '</div>' + U.kv([
      ['Proposer', U.who(p, 'Rank ' + p.rank + ' · ' + U.pct(p.share * 100) + ' of voting power', path(S, 'staking/' + p.rank))],
      ['Time', '<time data-age="' + b.time + '">' + U.ago(S.now - b.time) + '</time><br><span class="dim">' + U.clock(b.time) + '</span>'],
      ['Transactions', tx ? '<a href="' + path(S, 'blocks/' + head) + '">' + tx + ' in this block</a>' : '<span class="dim">None in this block</span>'],
      ['Block ID', U.hashText(U.hex64(l.id + ':block:' + head))],
      ['App hash', U.hashText(l.appHash + '…')]
    ]) + '</div>';
    const endpoints = U.panel({ title: 'RPC endpoint', icon: 'radio', body: '<ul class="list list--bleed">' + l.rpc.map((e, i) => '<li class="li' + (i === S.endpoint[l.id] ? ' is-on' : '') + '"><span class="li-main"><span class="li-title">' + esc(e.provider) + '</span><span class="li-sub mono">' + esc(U.host(e.url)) + '</span></span><span class="li-side num">' + e.ms + ' ms</span><span class="li-side">' + (i === S.endpoint[l.id] ? U.status('live', 'In use') : U.btn('Use', { act: 'endpoint-use', data: 'data-i="' + i + '"', cls: 'btn--sm btn--quiet' })) + '</span></li>').join('') + '</ul>'
      + '<p class="note">The explorer reads this RPC only, through <code>/abci_query</code> and <code>/tx_search</code>. Keplr also receives <span class="mono">' + esc(U.host(l.rest[0])) + '</span> as the lane’s REST address.</p>' });
    const pr = D.proposals.filter((x) => x.status === 'voting')[0];
    const gov = U.panel({ title: 'Governance', icon: 'vote', meta: pr ? '1 proposal voting' : 'No vote open', body: pr ? '<a class="li-title" href="' + path(S, 'governance/' + pr.id) + '">#' + pr.id + ' · ' + esc(pr.title) + '</a><div class="gap"></div>' + U.tally(pr.tally) + '<div class="gap-s"></div><div class="legend"><span><i class="sw sw--y"></i>Yes ' + U.pct(pr.tally.yes) + '</span><span><i class="sw sw--n"></i>No ' + U.pct(pr.tally.no) + '</span><span><i class="sw sw--a"></i>Abstain ' + U.pct(pr.tally.abstain) + '</span><span><i class="sw sw--v"></i>Veto ' + U.pct(pr.tally.veto) + '</span></div>' : U.empty({ icon: 'vote', title: 'No proposal is voting', text: 'Open and finished proposals are listed together.' }), foot: '<span>' + (pr ? 'Voting ends in ' + U.left(Date.parse(pr.votingEnd) - S.now) : '') + '</span><a href="' + path(S, 'governance') + '">All proposals</a>' });
    out += '<div class="grid split"><div data-frag="latest">' + U.panel({ id: 'latest', title: 'Latest block', icon: 'cube', meta: '<a class="id" href="' + path(S, 'blocks/' + head) + '">#' + n(head) + '</a>', body: latest, foot: '<span>Each node is a validator, sized by voting power. Filled nodes signed this block. Ember proposed it.</span>' }) + '</div><div class="stack">' + endpoints + gov + '</div></div>';
    const stake = !mine
      ? U.panel({ title: 'Your stake', icon: 'wallet', body: '<p class="muted">Connect Keplr to see your balance, delegations and rewards on ' + esc(l.name) + '.</p><div class="gap"></div>' + keplrCta(S, { primary: true }) + '<ul class="list list--bleed-b">' + keplrRules(l) + '</ul>' })
      : U.panel({ title: 'Your stake', icon: 'wallet', meta: (k.added === l.id ? U.status('live', 'Connected') : U.status('warn', L[k.added] ? 'Keplr holds ' + L[k.added].name : 'Check the lane Keplr holds')) + sample(S), body: U.mini([['Available', n(A.available) + ' <small>LUNA</small>'], ['Staked', n(A.delegations.reduce((a, x) => a + x.amount, 0)) + ' <small>LUNA</small>'], ['Rewards', A.rewards.toFixed(4) + ' <small>LUNA</small>'], ['Unbonding', n(A.unbonding) + ' <small>LUNA</small>']])
        + '<ul class="list list--bleed-b">' + A.delegations.map((d) => { const v = VS[d.rank - 1]; return '<li class="li">' + U.who(v, '', path(S, 'staking/' + v.rank)) + '<span class="li-side num">' + n(d.amount) + ' LUNA</span></li>'; }).join('') + '</ul>', foot: '<a href="' + path(S, 'account') + '">View account</a>' });
    out += '<div class="grid split">'
      + U.panel({ title: 'Recent blocks', icon: 'cube', meta: '<a href="' + path(S, 'blocks') + '">All blocks</a>', flush: true, body: '<div class="tscroll" data-frag="blocks">' + blocksTable(S, 7) + '</div>' })
      + stake + '</div>';
    out += '<div class="grid g2">'
      + U.panel({ title: 'Validators', icon: 'users', meta: '7 of 7 in the active set', flush: true, body: '<ul class="list">' + VS.map((v) => '<li class="li">' + U.who(v, v.site ? esc(v.site) : 'Commission ' + U.pct(v.commission, 1), path(S, 'staking/' + v.rank)) + '<span class="cellbar">' + U.bar(v.share) + '<span class="num li-side">' + U.pct(v.share) + '</span></span></li>').join('') + '</ul>', foot: '<a href="' + path(S, 'staking') + '">Open staking</a><span>Bonded ' + n(VS.reduce((a, v) => a + v.tokens, 0)) + ' LUNA</span>' })
      + U.panel({ title: 'Node', icon: 'info', body: U.kv([
        ['Application', '<span class="mono">' + esc(l.appVersion) + '</span>'],
        ['Git commit', U.hashText(l.commit)],
        ['CometBFT', '<span class="mono">' + esc(l.comet.replace('CometBFT ', '')) + '</span>'],
        ['SDK', esc(l.sdk)],
        ['Go', '<span class="mono">' + esc(l.goVersion) + '</span>'],
        ['Peers', '<span class="mono">' + l.peers + ' connected</span>'],
        ['Snapshot', esc(l.snapshot)],
        ['Upgrade target', esc(l.target || 'None. This is the control.')]
      ]) })
      + '</div>';
    return out;
  }

  /* ---------- staking ---------- */

  function validatorRow(S, v) {
    const mine = !!S.k.address, staked = D.account.delegations.find((d) => d.rank === v.rank);
    return '<tr><td class="num dim">' + v.rank + '</td>'
      + '<td>' + U.who(v, (v.site ? esc(v.site) : 'Min self 1 LUNA'), path(S, 'staking/' + v.rank)) + '</td>'
      + '<td class="r num">' + n(v.tokens) + '</td>'
      + '<td><span class="cellbar">' + U.bar(v.share) + '<span class="num">' + U.pct(v.share) + '</span></span></td>'
      + '<td class="r num">' + U.pct(v.commission, 1) + '</td>'
      + '<td>' + (mine ? (staked ? '<span class="t-live">' + n(staked.amount) + ' LUNA</span>' : '<span class="dim">None</span>') : '<span class="dim">' + U.pct(100 - v.missed, 1) + '</span>') + '</td>'
      + '<td class="r">' + (mine ? U.btn('Delegate', { act: 'sign', data: 'data-kind="delegate" data-rank="' + v.rank + '"', cls: 'btn--sm btn--primary' }) : U.btn('Details', { href: path(S, 'staking/' + v.rank), cls: 'btn--sm btn--quiet' })) + '</td></tr>';
  }

  function staking(S) {
    const l = S.lane, tab = S.tab('staking', 'active'), C = D.counts, mine = !!S.k.address;
    const seg = '<div class="seg" role="group" aria-label="Validator set">' + [['active', 'Active', C.active], ['unbonding', 'Unbonding', C.unbonding], ['unbonded', 'Unbonded', C.unbonded]].map((t) => '<button type="button" data-act="tab" data-view="staking" data-tab="' + t[0] + '" aria-pressed="' + (tab === t[0]) + '">' + t[1] + '<span class="count">' + t[2] + '</span></button>').join('') + '</div>';
    let rows, total;
    if (tab === 'active') {
      total = C.active;
      rows = VS.map((v) => validatorRow(S, v)).join('');
    } else {
      const list = D.inactive.filter((x) => x.status === tab);
      total = C[tab];
      rows = list.map((x) => '<tr><td class="dim">–</td><td>' + U.who(x, esc(x.site)) + '</td><td class="r dim">–</td><td class="dim">–</td><td class="r dim">–</td><td>' + (x.jailed ? U.chip('danger', 'Jailed') : U.chip('', tab === 'unbonding' ? 'Unbonding' : 'Unbonded')) + '</td><td class="r dim">–</td></tr>').join('');
    }
    const shown = tab === 'active' ? C.active : D.inactive.filter((x) => x.status === tab).length;
    return pagehead('<h1>' + U.status('live', l.name + ' · Staking') + '</h1>', 'Seven validators hold the active set on this lane. Commission cannot go below 5%.', keplrCta(S))
      + laneBanner(S)
      + U.readout([['Inflation', '7.00%'], ['Unbonding', '21 <small>days</small>'], ['Max validators', '7'], ['Min commission', '5.00%'], ['Double sign slash', '5.00%'], ['Downtime slash', '0.01%']])
      + '<div class="grid">' + U.panel({ title: 'Validators', icon: 'users', meta: seg, flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">Rank</th><th scope="col">Validator</th><th scope="col" class="r">Voting power</th><th scope="col">Share</th><th scope="col" class="r">Commission</th><th scope="col">' + (mine ? 'My stake' : 'Uptime') + '</th><th scope="col" class="r">' + (mine ? 'Action' : '') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
        foot: '<span>Showing ' + shown + ' of ' + total + ' ' + (tab === 'active' ? 'active validators' : tab + ' validators carried in the lane state') + '</span>' + (mine ? '' : '<span>' + U.btn('Connect Keplr to delegate', { act: 'keplr', icon: 'wallet', cls: 'btn--sm' }) + '</span>') }) + '</div>';
  }

  function validator(S) {
    const v = VS[Number(S.param) - 1];
    if (!v) return notFound(S, 'Validator');
    const mine = !!S.k.address, staked = D.account.delegations.find((d) => d.rank === v.rank);
    const scale = '<div class="scale" role="img" aria-label="Commission ' + U.pct(v.commission, 1) + ' of a maximum ' + U.pct(v.max, 1) + '"><i style="width:' + (v.commission / v.max) * 100 + '%"></i><b style="left:' + (v.commission / v.max) * 100 + '%"></b></div>'
      + '<div class="hint hint--row"><span>0%</span><span>Max ' + U.pct(v.max, 1) + '</span></div>';
    const actions = backTo(S, 'All validators', 'staking') + (mine
      ? U.btn('Delegate', { act: 'sign', data: 'data-kind="delegate" data-rank="' + v.rank + '"', cls: 'btn--primary' }) + (staked ? U.btn('Redelegate', { act: 'sign', data: 'data-kind="redelegate" data-rank="' + v.rank + '"', cls: 'btn--quiet' }) + U.btn('Undelegate', { act: 'sign', data: 'data-kind="undelegate" data-rank="' + v.rank + '"', cls: 'btn--quiet' }) : '')
      : keplrCta(S));
    return pagehead('<h1><span class="mg mg--lg">' + esc(v.moniker.replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()) + '</span>' + U.status('live', esc(v.moniker)) + '</h1>',
      v.rank + ' of 7 in the active set on ' + esc(S.lane.name) + '.' + (v.site ? ' <a href="https://' + esc(v.site) + '" target="_blank" rel="noopener noreferrer">' + esc(v.site) + '</a>' : ''), actions)
      + laneBanner(S)
      + U.readout([['Rank', String(v.rank)], ['Voting power', n(v.tokens) + ' <small>LUNA</small>'], ['Share', U.pct(v.share)], ['Commission', U.pct(v.commission, 1)], ['Max commission', U.pct(v.max, 1)], ['Window · sample', (100 - v.missed) + ' <small>of 100 signed</small>']])
      + '<div class="grid g2">'
      + U.panel({ title: 'Commission', icon: 'sliders', body: scale + U.kv([['Rate', U.pct(v.commission, 1)], ['Maximum', U.pct(v.max, 1)], ['Changes', 'At most once per day'], ['Unbonding', '21 days']]) })
      + U.panel({ title: 'Signed blocks', icon: 'pulse', meta: U.chip('warn', 'Sample'), body: '<div class="ubars-wrap">' + U.ubars(v.rank) + '</div><p class="note">Last 100 blocks on ' + esc(S.lane.name) + '. Hollow marks a missed block. Minimum uptime per window is 5% of 10,000 blocks. Signed and missed counts are sample data.</p>' })
      + '</div><div class="grid g2">'
      + U.panel({ title: 'About', icon: 'info', body: U.kv([['Website', v.site ? '<a href="https://' + esc(v.site) + '" target="_blank" rel="noopener noreferrer">' + esc(v.site) + '</a>' : '<span class="dim">Not provided</span>'], ['Logo and details', '<span class="dim">Loaded at runtime from the validator’s Keybase identity</span>'], ['Bond denom', '<span class="mono">uluna</span>']]) })
      + (mine ? U.panel({ title: 'Your delegation', icon: 'wallet', meta: sample(S), body: staked ? U.mini([['Delegated', n(staked.amount) + ' <small>LUNA</small>'], ['Rewards', (staked.amount * 0.0026).toFixed(4) + ' <small>LUNA</small>']]) : U.empty({ icon: 'wallet', title: 'No delegation to ' + esc(v.short), text: 'You hold no stake with this validator.', action: U.btn('Delegate', { act: 'sign', data: 'data-kind="delegate" data-rank="' + v.rank + '"', cls: 'btn--primary btn--sm' }) }) })
        : U.panel({ title: 'Your delegation', icon: 'wallet', body: U.empty({ icon: 'wallet', title: 'Connect Keplr to see your stake here', text: 'Delegations and rewards are read from ' + esc(S.lane.name) + ' for your address.', action: keplrCta(S) }) }))
      + '</div>';
  }

  /* ---------- governance ---------- */

  function proposalRows(S, status) {
    return D.proposals.filter((p) => p.status === status).map((p) => {
      const t = p.tally;
      return '<tr><td>' + idLink(path(S, 'governance/' + p.id), '#' + p.id) + '</td>'
        + '<td><a href="' + path(S, 'governance/' + p.id) + '">' + esc(p.title) + '</a><br><span class="dim">' + esc(p.type) + '</span></td>'
        + '<td>' + (t ? U.tally(t) + '<div class="hint hint--t">Yes ' + U.pct(t.yes) + ' · No ' + U.pct(t.no) + ' · Abstain ' + U.pct(t.abstain) + '</div>' : '<span class="dim">Not returned by this lane</span>') + '</td>'
        + '<td>' + U.status(status === 'voting' ? 'live' : status === 'passed' ? 'live' : 'danger', status === 'voting' ? 'Voting' : status === 'passed' ? 'Passed' : 'Rejected') + '</td>'
        + '<td class="muted">' + (status === 'voting' ? 'ends in ' + U.left(Date.parse(p.votingEnd) - S.now) : 'ended ' + U.clock(Date.parse(p.votingEnd)).slice(0, 11)) + '</td>'
        + '<td class="r">' + (status === 'voting' ? U.btn('Vote', { act: 'sign', data: 'data-kind="vote" data-proposal="' + p.id + '"', cls: 'btn--sm btn--primary' }) : U.btn('Open', { href: path(S, 'governance/' + p.id), cls: 'btn--sm btn--quiet' })) + '</td></tr>';
    }).join('');
  }

  function governance(S) {
    const tab = S.tab('governance', 'voting');
    const count = (s) => D.proposals.filter((p) => p.status === s).length;
    const seg = '<div class="seg" role="group" aria-label="Proposal status">' + [['voting', 'Voting'], ['passed', 'Passed'], ['rejected', 'Rejected']].map((t) => '<button type="button" data-act="tab" data-view="governance" data-tab="' + t[0] + '" aria-pressed="' + (tab === t[0]) + '">' + t[1] + '<span class="count">' + count(t[0]) + '</span></button>').join('') + '</div>';
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · Governance') + '</h1>', 'A regular vote lasts 7 days and needs 5,000 LUNA to reach the ballot. An expedited vote lasts 24 hours.', keplrCta(S))
      + laneBanner(S)
      + U.readout([['Voting period', '7 <small>days</small>'], ['Min deposit', '5,000 <small>LUNA</small>'], ['Quorum', '30.00%'], ['Threshold', '50.00%'], ['Veto threshold', '33.40%']])
      + '<div class="grid">' + U.panel({ title: 'Proposals', icon: 'vote', meta: seg, flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">#</th><th scope="col">Title</th><th scope="col" class="th-wide">Tally</th><th scope="col">Status</th><th scope="col">Time</th><th scope="col" class="r">Action</th></tr></thead><tbody>' + proposalRows(S, tab) + '</tbody></table></div>' }) + '</div>';
  }

  function proposal(S) {
    const p = D.proposals.find((x) => String(x.id) === S.param);
    if (!p) return notFound(S, 'Proposal');
    const t = p.tally, end = Date.parse(p.votingEnd), voting = p.status === 'voting';
    const opts = [['Yes', t ? t.yes : 0, 'y'], ['No', t ? t.no : 0, 'n'], ['Abstain', t ? t.abstain : 0, 'a'], ['No with veto', t ? t.veto : 0, 'v']];
    const tally = '<ul class="list list--bleed-d">' + opts.map((o) => '<li class="li"><span class="li-main"><span class="li-title">' + o[0] + '</span><span class="bar bar--full"><i class="' + o[2] + '" style="width:' + o[1] + '%"></i></span></span><span class="li-side num">' + U.pct(o[1]) + '</span></li>').join('') + '</ul>'
      + (t ? '<p class="note">Passes above 50% yes and below 33.40% veto, once 30% of staked LUNA has voted.</p>' : '');
    const timeline = '<div class="steps">' + [['Submitted', U.clock(Date.parse(p.submitted))], ['Voting opened', U.clock(Date.parse(p.submitted))], ['Voting ' + (voting ? 'ends' : 'ended'), U.clock(end) + (voting ? ' · in ' + U.left(end - S.now) : '')]].map((s, i) => '<div class="step' + (i < 2 || !voting ? ' is-done' : ' is-now') + '"><span class="step-dot"></span><div><div class="step-title">' + s[0] + '</div><div class="step-sub">' + s[1] + '</div></div></div>').join('') + '</div>';
    return pagehead('<h1>' + U.status(voting ? 'live' : p.status === 'passed' ? 'live' : 'danger', voting ? 'Voting' : p.status === 'passed' ? 'Passed' : 'Rejected') + '<span class="dim">#' + p.id + '</span></h1>', esc(p.title),
      backTo(S, 'All proposals', 'governance') + (voting ? (!!S.k.address ? U.btn('Vote', { act: 'sign', data: 'data-kind="vote" data-proposal="' + p.id + '"', cls: 'btn--primary', icon: 'vote' }) : keplrCta(S)) : ''))
      + laneBanner(S)
      + '<div class="grid split"><div class="stack">'
      + U.panel({ title: 'Summary', icon: 'book', body: '<p class="muted measure">' + esc(p.summary || 'The proposal carries no summary on this lane.') + '</p>' + U.kv([['Type', esc(p.type)], ['Submitted', '<span class="mono">' + U.clock(Date.parse(p.submitted)) + '</span>'], ['Deposit', '5,000 <span class="mono">LUNA</span>']]) })
      + U.panel({ title: 'Timeline', icon: 'clock', body: timeline })
      + '</div><div class="stack">'
      + U.panel({ title: 'Tally', icon: 'vote', body: t ? tally : U.empty({ icon: 'vote', title: 'No tally returned', text: 'This lane’s governance module returns an empty tally for finished proposals carried across the fork.' }) })
      + (voting ? U.panel({ title: 'Your vote', icon: 'wallet', body: !!S.k.address ? '<p class="muted">You have not voted on this proposal with ' + esc(S.k.address.slice(0, 12)) + '…</p><div class="gap"></div>' + U.btn('Vote', { act: 'sign', data: 'data-kind="vote" data-proposal="' + p.id + '"', cls: 'btn--primary' }) : U.empty({ icon: 'wallet', title: 'Connect Keplr to vote', text: 'Your vote is signed for ' + esc(S.lane.name) + ' and broadcast to its RPC.', action: keplrCta(S) }) }) : '')
      + '</div></div>';
  }

  /* ---------- blocks and transactions ---------- */

  function blocks(S) {
    const rec = S.sim.recent[S.lane.id];
    const values = rec.slice(0, 48).map((b) => S.txsAt(S.lane.id, b.height).length).reverse();
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · Blocks') + '</h1>', 'Blocks arrive about every ' + U.f1(S.lane.blockTime) + ' seconds. Open any block by height through search.', U.btn('Search', { act: 'search', icon: 'search' }))
      + '<div class="grid">' + U.panel({ title: 'Latest blocks', icon: 'cube', meta: '<span data-live="head:' + S.lane.id + '">#' + n(S.sim.heads[S.lane.id]) + '</span>', flush: true, body: '<div data-frag="spark" class="pad-spark">' + U.spark(values) + '<p class="hint hint--t">Transactions per block, last 48 blocks</p></div><div class="tscroll" data-frag="blocks">' + blocksTable(S, 18) + '</div>', foot: '<span>Showing the latest 18 of ' + n(S.sim.heads[S.lane.id] - D.FORK) + ' blocks since the fork</span>' }) + '</div>';
  }

  function block(S) {
    const l = S.lane, height = Number(S.param), head = S.sim.heads[l.id];
    if (!Number.isInteger(height) || height < D.FORK + 1 || height > head) {
      return pagehead('<h1>Block</h1>') + '<div class="grid">' + U.panel({ body: U.empty({ icon: 'cube', title: 'This lane holds blocks ' + n(D.FORK + 1) + ' to ' + n(head), text: height > head ? 'Block ' + n(height) + ' has not been produced yet. At ' + U.f1(l.blockTime) + ' seconds per block it is about ' + U.left((height - head) * 5300).replace('ended', 'now') + ' away.' : 'Check the height and try again.', action: U.btn('Open the latest block', { href: path(S, 'blocks/' + head), cls: 'btn--primary' }) }) }) + '</div>';
    }
    const b = S.block(l.id, height), p = VS[b.proposer - 1], txs = S.txsAt(l.id, height);
    const nav = '<div class="actions">' + backTo(S, 'All blocks', 'blocks') + (height > D.FORK + 1 ? U.btn('', { href: path(S, 'blocks/' + (height - 1)), icon: 'left', cls: 'btn--icon btn--quiet', title: 'Previous block' }) : '') + (height < head ? U.btn('', { href: path(S, 'blocks/' + (height + 1)), icon: 'right', cls: 'btn--icon btn--quiet', title: 'Next block' }) : '') + '</div>';
    return pagehead('<h1>Block <span class="mono">#' + n(height) + '</span></h1>', (height === head ? 'The latest block on ' : 'On ') + esc(l.name) + '.', nav)
      + U.readout([['Time', '<time data-age="' + b.time + '">' + U.ago(S.now - b.time) + '</time>'], ['Proposer', '<a class="linklike" href="' + path(S, 'staking/' + p.rank) + '">' + esc(p.moniker) + '</a>'], ['Transactions', String(txs.length)], ['Signatures', b.signatures + ' <small>of ' + VS.length + '</small>'], ['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>']])
      + '<div class="grid g2">'
      + U.panel({ title: 'Hashes', icon: 'code', body: U.kv([['Block ID', U.hashText(U.hex64(l.id + ':block:' + height))], ['App hash', height === L[l.id].height ? U.hashText(l.appHash + '…') : U.hashText(U.hex64(l.id + ':app:' + height))], ['Data hash', U.hashText(U.hex64(l.id + ':data:' + height))], ['Evidence hash', U.hashText('47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU')], ['Last commit', U.hashText(U.hex64(l.id + ':commit:' + height))]]) })
      + U.panel({ title: 'Signatures', icon: 'check', flush: true, body: '<ul class="list">' + VS.map((v) => { const ok = v.rank !== b.missRank; return '<li class="li">' + U.who(v, v.rank === b.proposer ? 'Proposer' : '', path(S, 'staking/' + v.rank)) + '<span class="li-side">' + (ok ? U.status('live', 'Signed') : U.status('danger', 'Missed')) + '</span></li>'; }).join('') + '</ul>' })
      + '</div>'
      + '<div class="grid">' + U.panel({ title: 'Transactions', icon: 'swap', meta: txs.length + ' in this block', flush: true, body: txs.length ? '<div class="tscroll">' + txTable(S, txs) + '</div>' : U.empty({ icon: 'swap', title: 'No transactions in this block', text: 'Most blocks on a rehearsal lane are empty.' }) }) + '</div>';
  }

  function transactions(S) {
    const tab = S.tab('transactions', 'sample'), l = S.lane;
    const seg = '<div class="seg" role="group" aria-label="Transaction source"><button type="button" data-act="tab" data-view="transactions" data-tab="sample" aria-pressed="' + (tab === 'sample') + '">Sample rows</button><button type="button" data-act="tab" data-view="transactions" data-tab="live" aria-pressed="' + (tab === 'live') + '">Live result</button></div>';
    const rows = tab === 'sample' ? S.sampleTxs(l.id) : [];
    return pagehead('<h1>' + U.status('live', l.name + ' · Transactions') + '</h1>', 'Transactions come from the RPC’s own indexer through <code>/tx_search</code> and are decoded in the browser.', U.btn('Search', { act: 'search', icon: 'search' }))
      + (tab === 'sample' ? '<div class="banner banner--info">' + icon('info') + '<div class="banner-body"><strong>These rows are sample data.</strong><p>The RPC has indexed no transaction since the fork at ' + n(D.FORK + 1) + '. Switch to the live result to see what the page shows until then.</p></div></div>' : '')
      + '<div class="grid">' + U.panel({ title: 'Transactions', icon: 'swap', meta: seg, flush: true, body: rows.length ? '<div class="tscroll">' + txTable(S, rows) + '</div>' : U.empty({ icon: 'swap', title: 'No transactions indexed', text: 'Nothing has been included in a block since the fork at ' + n(D.FORK + 1) + '. New transactions appear here as the indexer records them.' }) }) + '</div>';
  }

  function tx(S) {
    const t = S.tx(S.param);
    if (!t) return notFound(S, 'Transaction');
    const a = U.addr(t.signer), gas = Math.round((Number(t.gas[0]) / Number(t.gas[1])) * 100);
    const msg = t.kind === 'vote'
      ? [['Proposal', '#' + t.proposal], ['Option', t.option], ['Voter', '<span class="mono">' + esc(a) + '</span>']]
      : t.kind === 'delegate' || t.kind === 'redelegate' || t.kind === 'undelegate'
        ? [['Delegator', '<span class="mono">' + esc(a) + '</span>'], ['Validator', esc(t.to)], ['Amount', '<span class="mono">' + t.amount + '</span>'], ['Denom', '<span class="mono">uluna</span>']]
        : [['Signer', '<span class="mono">' + esc(a) + '</span>'], ['Counterparty', '<span class="mono">' + esc(t.to) + '</span>'], ['Memo', t.memo ? esc(t.memo) : '<span class="dim">None</span>']];
    const raw = JSON.stringify({ height: String(t.height), txhash: t.hash, tx_response: { code: t.ok ? 0 : 5, gas_wanted: t.gas[1], gas_used: t.gas[0], raw_log: t.ok ? '[]' : t.error } }, null, 2);
    return pagehead('<h1>' + U.status(t.ok ? 'live' : 'danger', t.ok ? 'Success' : 'Failed') + '<span>Transaction</span></h1>',
      '<span class="hash">' + U.hashText(t.hash) + '</span>',
      backTo(S, 'All transactions', 'transactions') + U.btn('Copy hash', { act: 'copy', data: 'data-copy="' + t.hash + '"', icon: 'copy', cls: 'btn--quiet' }))
      + '<div class="banner banner--info">' + icon('info') + '<div class="banner-body"><strong>This is a sample transaction.</strong><p>The RPC has indexed no transaction since the fork at ' + n(D.FORK + 1) + '. It shows what the page carries once one is.</p></div></div>'
      + U.readout([['Block', idLink(path(S, 'blocks/' + t.height), n(t.height))], ['Time', '<time data-age="' + t.time + '">' + U.ago(S.now - t.time) + '</time>'], ['Fee', t.fee + ' <small>LUNA</small>'], ['Gas', n(Number(t.gas[0])) + ' <small>of ' + n(Number(t.gas[1])) + '</small>'], ['Signer', idLink(path(S, 'account/' + a), shortAddr(a))]])
      + (t.ok ? '' : '<div class="banner">' + icon('alert') + '<div class="banner-body"><strong>The message failed.</strong><p>' + esc(t.error) + '</p></div></div>')
      + '<div class="grid g2">'
      + U.panel({ title: 'Message', icon: 'swap', body: '<div>' + U.chip('', t.type) + '</div><div class="gap"></div>' + U.kv(msg) + '<p class="note">Gas used ' + gas + '% of the amount offered.</p><div class="scale" style="margin-top:8px"><i style="width:' + gas + '%"></i></div>' })
      + U.panel({ title: 'Raw', icon: 'code', meta: '<button type="button" class="linklike" data-act="copy" data-copy="' + esc(raw) + '">Copy JSON</button>', body: '<pre class="raw">' + esc(raw) + '</pre>' })
      + '</div>';
  }

  /* ---------- uptime, parameters, ibc, consensus, cosmwasm ---------- */

  function uptime(S) {
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · Uptime') + '</h1>', 'A validator is jailed for ten minutes after missing more than 5% of a 10,000-block window.', keplrCta(S))
      + laneBanner(S)
      + '<div class="banner banner--info">' + icon('info') + '<div class="banner-body"><strong>Signed and missed counts are sample data.</strong><p>The production build reads them from the slashing module. Until then each row stands in for that reading.</p></div></div>'
      + '<div class="grid">' + U.panel({ title: 'Signed blocks', icon: 'pulse', meta: U.chip('warn', 'Sample'), flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">Validator</th><th scope="col">Last 100 blocks</th><th scope="col" class="r">Missed</th><th scope="col" class="r">Window</th></tr></thead><tbody>'
        + VS.map((v) => '<tr><td>' + U.who(v, '', path(S, 'staking/' + v.rank)) + '</td><td><div class="ubars-wrap">' + U.ubars(v.rank) + '</div></td><td class="r num">' + (v.missed ? '<span class="t-warn">' + v.missed + '</span>' : '<span class="dim">0</span>') + '</td><td class="r num">' + U.pct(100 - v.missed, 1) + '</td></tr>').join('')
        + '</tbody></table></div>', foot: '<div class="legend"><span><i class="sw sw--live"></i>Signed</span><span><i class="sw sw--miss"></i>Missed</span></div><span>Minimum uptime per window 5.00%</span>' }) + '</div>';
  }

  function parameters(S) {
    const g = [['Staking', 'users'], ['Slashing', 'alert'], ['Governance', 'vote'], ['Distribution', 'swap'], ['Mint', 'drop'], ['Auth', 'code']];
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · Parameters') + '</h1>', 'Module parameters as this lane carries them. Governance sets them, so lanes can differ after a fork.', '')
      + '<div class="grid g3">' + g.map((x) => U.panel({ title: x[0], icon: x[1], body: U.kv(P[x[0].toLowerCase()].map((r) => [r[0], '<span class="mono">' + esc(r[1]) + '</span>'])) })).join('') + '</div>';
  }

  function ibc(S) {
    const kind = { Open: 'live', Init: 'warn', Tryopen: 'warn', Closed: 'danger' };
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · IBC') + '</h1>', 'Connections and channels are part of the state each lane carried forward from the fork.', '')
      + '<div class="grid">' + U.panel({ title: 'Channels', icon: 'link', meta: 'Sorted by channel, highest first', flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">Channel</th><th scope="col">State</th><th scope="col">Connection</th><th scope="col">Port</th><th scope="col">Counterparty</th><th scope="col">Ordering</th></tr></thead><tbody>'
        + D.ibc.map((c) => '<tr><td>' + '<span class="id">' + c[0] + '</span>' + '</td><td>' + U.chip(kind[c[1]] === 'live' ? 'live' : kind[c[1]] === 'danger' ? 'danger' : 'warn', c[1]) + '</td><td class="mono">' + c[2] + '</td><td>' + U.hashText(c[3]) + '</td><td><span class="mono">' + esc(c[5] ? c[4] + ' · ' + c[5] : c[4]) + '</span></td><td class="muted">' + c[6] + '</td></tr>').join('')
        + '</tbody></table></div>', foot: '<span>Showing 8 channels. Connection-0 and connection-1 lead to client 07-tendermint-760.</span>' }) + '</div>';
  }

  function consensus(S) {
    const l = S.lane, b = S.sim.recent[l.id][0];
    const bits = '<span class="bits" role="img" aria-label="' + b.signatures + ' of ' + VS.length + ' set">' + VS.map((v) => '<i class="' + (v.rank !== b.missRank ? 'is-set' : '') + '"></i>').join('') + '</span>';
    return pagehead('<h1>' + U.status('live', l.name + ' · Consensus') + '</h1>', 'Round state as the RPC node reports it through <code>/consensus_state</code>.', '')
      + U.readout([['Height / round / step', '<span class="mono" data-frag="hrs">' + n(b.height) + ' / 0 / 1</span>', 'lead'], ['Proposer', '<a class="linklike" href="' + path(S, 'staking/' + b.proposer) + '">' + esc(VS[b.proposer - 1].moniker) + '</a>'], ['Prevotes', b.signatures + ' <small>of ' + VS.length + '</small>'], ['Precommits', b.signatures + ' <small>of ' + VS.length + '</small>'], ['Round', '0 of 0']])
      + '<div class="grid g2">'
      + U.panel({ title: 'Round 0', icon: 'layers', body: U.kv([['Prevotes bit array', bits], ['Precommits bit array', bits], ['Step', '1 · Propose'], ['Evidence', '<span class="dim">None in this round</span>']]) })
      + U.panel({ title: 'Votes by validator', icon: 'check', flush: true, body: '<ul class="list">' + VS.map((v) => { const ok = v.rank !== b.missRank; return '<li class="li">' + U.who(v, '', path(S, 'staking/' + v.rank)) + '<span class="li-side">' + (ok ? U.status('live', 'Precommit') : U.status('danger', 'Nil')) + '</span></li>'; }).join('') + '</ul>' })
      + '</div>';
  }

  function cosmwasm(S) {
    return pagehead('<h1>' + U.status('live', S.lane.name + ' · CosmWasm') + '</h1>', 'Code stored on the lane. Permissions and contract state are carried from the fork.', '')
      + '<div class="grid">' + U.panel({ title: 'Code', icon: 'code', flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col" class="r">Code ID</th><th scope="col">Creator</th><th scope="col">Instantiate permission</th></tr></thead><tbody>'
        + D.wasm.map((c) => '<tr><td class="r num">' + '<span class="id">' + c[0] + '</span>' + '</td><td><span class="mono">' + c[1] + '…</span></td><td>' + U.chip('', c[2]) + '</td></tr>').join('')
        + '</tbody></table></div>', foot: '<span>Showing the first 5 codes, lowest first.</span>' }) + '</div>';
  }

  /* ---------- xLUNA (v2) ---------- */

  function xluna(S) {
    const X = D.xluna;
    const steps = [['Deposit', 'LUNA in, xLUNA out, in the same transaction. No queue and no partial fill.'], ['Rewards', 'Staking rewards are withdrawn and delegated at each settlement.'], ['Redeem', 'xLUNA goes into the open exit batch and keeps earning until it closes.'], ['Claim', 'LUNA is paid from the claims account 21 days after the batch closes.']];
    return pagehead('<h1>' + U.status('live', 'Pledge v2 · xLUNA') + '</h1>', 'A liquid staking receipt issued by the chain itself. No contract owner, keeper bot or protocol fee stands between a holder and the stake.', U.btn('Read the guide', { href: JOIN + '/liquid-staking/', blank: true, icon: 'out' }))
      + '<div class="banner banner--info">' + icon('info') + '<div class="banner-body"><strong>Figures below are illustrative.</strong><p>The module arrives with the v2.23 upgrade and starts with deposits disabled until governance enables them. Numbers follow the worked example in the guide.</p></div></div>'
      + U.readout([['Rate', '1.20 <small>LUNA per xLUNA</small>', 'lead'], ['Backing', n(X.backing) + ' <small>LUNA delegated</small>'], ['Supply', n(X.supply) + ' <small>xLUNA</small>'], ['Protocol fee', X.fee], ['Exit', X.exit], ['Settlement', X.settlement]])
      + '<div class="grid split">'
      + U.panel({ title: 'Stake targets', icon: 'users', flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">Validator</th><th scope="col" class="r">Weight</th><th scope="col" class="r">Delegated</th><th scope="col" class="r">Below target</th></tr></thead><tbody>'
        + VS.map((v) => { const d = X.backing / 7; return '<tr><td>' + U.who(v, '', '#/pledge-2/staking/' + v.rank) + '</td><td class="r num">1</td><td class="r num">' + n(d) + '</td><td class="r num dim">' + n(d * 0.02) + '</td></tr>'; }).join('')
        + '</tbody></table></div>', foot: '<span>Governance names up to 32 targets with positive weights. A deposit goes to the target furthest below its share.</span>' })
      + U.panel({ title: 'Life of a deposit', icon: 'drop', body: '<div class="steps">' + steps.map((s, i) => '<div class="step' + (i === 0 ? ' is-done' : '') + '"><span class="step-dot"></span><div><div class="step-title">' + (i + 1) + '. ' + s[0] + '</div><div class="step-sub">' + s[1] + '</div></div></div>').join('') + '</div>' })
      + '</div>';
  }

  /* ---------- account ---------- */

  function account(S) {
    const A = D.account, self = S.param === 'connected', a = self ? (S.k.address || U.addr('connected')) : U.addr(S.param || 'a');
    const staked = A.delegations.reduce((s, d) => s + d.amount, 0);
    const rows = S.sampleTxs(S.lane.id).filter((t) => t.signer === (self ? 'self' : S.param));
    return pagehead('<h1>Account</h1>', '<span class="hash">' + U.hashText(a) + '</span>', self && S.k.address ? U.status('live', 'Connected with Keplr') + ' ' + sample(S) : '')
      + U.mini([['Available', n(self ? A.available : 8420.11) + ' <small>LUNA</small>'], ['Staked', n(staked) + ' <small>LUNA</small>'], ['Rewards', A.rewards.toFixed(4) + ' <small>LUNA</small>'], ['Unbonding', n(A.unbonding) + ' <small>LUNA</small>']])
      + '<div class="grid g2">'
      + U.panel({ title: 'Balances', icon: 'wallet', flush: true, body: '<ul class="list"><li class="li"><span class="li-main"><span class="li-title">LUNA</span><span class="li-sub mono">uluna</span></span><span class="li-side num">' + n(self ? A.available : 8420.11) + '</span></li></ul>' })
      + U.panel({ title: 'Unbonding', icon: 'clock', flush: true, body: '<ul class="list"><li class="li">' + U.who(VS[3], '', path(S, 'staking/4')) + '<span class="li-side num">' + n(A.unbonding) + ' LUNA</span><span class="li-side">completes in ' + A.unbondingLeft + '</span></li></ul>' })
      + '</div><div class="grid g2">'
      + U.panel({ title: 'Delegations', icon: 'users', flush: true, body: '<div class="tscroll"><table class="tbl"><thead><tr><th scope="col">Validator</th><th scope="col" class="r">Delegated</th><th scope="col" class="r">Rewards</th></tr></thead><tbody>'
        + A.delegations.map((d) => '<tr><td>' + U.who(VS[d.rank - 1], '', path(S, 'staking/' + d.rank)) + '</td><td class="r num">' + n(d.amount) + '</td><td class="r num">' + (d.amount * 0.0026).toFixed(4) + '</td></tr>').join('') + '</tbody></table></div>' })
      + U.panel({ title: 'Transactions', icon: 'swap', flush: true, body: rows.length ? '<div class="tscroll">' + txTable(S, rows) + '</div>' : U.empty({ icon: 'swap', title: 'No transactions indexed', text: 'Nothing from this account has been included since the fork.' }) })
      + '</div>';
  }

  /* ---------- not found ---------- */

  function notFound(S, what) {
    return pagehead('<h1>Not on this lane</h1>') + '<div class="grid">' + U.panel({ body: U.empty({ icon: 'search', title: (what || 'Page') + ' not found', text: 'It may belong to another lane, or it may not exist yet.', action: U.btn('Back to the lineage view', { href: '#/', cls: 'btn--primary' }) }) }) + '</div>';
  }

  PX.views = { lineage, overview, staking, validator, governance, proposal, blocks, block, transactions, tx, uptime, parameters, ibc, consensus, cosmwasm, xluna, account, notfound: notFound };
})();
