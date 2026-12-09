/* Pledge Explorer prototype: state, routing, live block simulation, overlays and the Keplr flow.
   With the Keplr extension present, connect and add-network call window.keplr for real.
   The prototype control can act a Keplr state out instead, and labels that as a preview wherever it shows. */
window.PX = window.PX || {};
(function () {
  'use strict';
  const D = PX.data, U = PX.ui, V = PX.views, L = D.laneById, VS = D.validators;
  const BT = 5300;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage can be unavailable */ } } };

  const S = {
    lane: null, view: 'lineage', param: '', now: Date.now(),
    endpoint: { v1: 0, v2: 0 }, tabs: {}, lang: 'en',
    k: { installed: false, added: null, address: null, real: false, realDetected: false, busy: false },
    sim: { heads: {}, last: {}, recent: {} },
    extra: [],
    preview: 'none',
    kbd: /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
  };

  function makeBlock(laneId, height, time) {
    const len = VS.length, p = ((height % len) + len) % len + 1;
    const missRank = height % 89 === 0 ? (p % len) + 1 : 0;
    return { lane: laneId, height, time, proposer: p, missRank, signatures: len - (missRank ? 1 : 0) };
  }

  S.tab = (view, fallback) => S.tabs[view] || fallback;
  S.block = (laneId, height) => {
    const found = S.sim.recent[laneId].find((b) => b.height === height);
    return found || makeBlock(laneId, height, S.sim.last[laneId] - (S.sim.heads[laneId] - height) * BT);
  };
  S.sampleTxs = (laneId) => D.txs.map((t, i) => Object.assign({}, t, {
    lane: laneId, height: L[laneId].height + t.offset, hash: U.hex64(laneId + ':tx:' + t.offset + ':' + i),
    time: S.sim.last[laneId] - (S.sim.heads[laneId] - (L[laneId].height + t.offset)) * BT
  })).concat(S.extra.filter((t) => t.lane === laneId));
  S.txsAt = (laneId, height) => S.sampleTxs(laneId).filter((t) => t.height === height);
  S.tx = (hash) => D.lanes.reduce((a, l) => (l.status === 'live' ? a.concat(S.sampleTxs(l.id)) : a), []).find((t) => t.hash.toLowerCase() === String(hash).toLowerCase());

  D.lanes.filter((l) => l.status === 'live').forEach((l) => {
    S.sim.heads[l.id] = l.height;
    S.sim.last[l.id] = S.now;
    S.sim.recent[l.id] = [];
    for (let i = 0; i < 48; i++) S.sim.recent[l.id].push(makeBlock(l.id, l.height - i, S.now - i * BT));
  });

  /* ---------- shell ---------- */

  const ob = (label, o) => {
    o = o || {};
    const attrs = ' class="oceanbtn' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '')
      + (o.act ? ' data-act="' + o.act + '"' : '') + (o.disabled ? ' disabled' : '') + (o.expanded ? ' aria-expanded="true"' : '') + (o.title ? ' title="' + U.esc(o.title) + '"' : '') + (o.iconOnly ? ' aria-label="' + U.esc(label) + '"' : '');
    const inner = (o.iconOnly && o.led && o.icon ? U.icon(o.icon) + U.led(o.led) : o.led ? U.led(o.led) : U.icon(o.icon)) + (o.iconOnly ? '' : o.mono ? '<span class="mono">' + U.esc(label) + '</span>' : '<span class="bt">' + U.esc(label) + '</span>');
    return o.href ? '<a' + attrs + ' href="' + o.href + '">' + inner + '</a>' : '<button type="button"' + attrs + '>' + inner + '</button>';
  };

  function keplrButton() {
    const k = S.k, here = S.lane && S.lane.status === 'live' ? S.lane : null;
    if (!k.installed) return ob('Connect Keplr', { act: 'keplr', icon: 'wallet', id: 'keplr-btn' });
    /* With the extension, "Connect Keplr" is always true: it adds the lane only when Keplr holds none for this chain-id. */
    if (!k.address) return ob(k.busy ? 'Waiting for Keplr' : here && !k.added && !k.real ? 'Add ' + here.name + ' to Keplr' : 'Connect Keplr', { act: 'keplr-connect', icon: 'wallet', cls: 'oceanbtn--sea', id: 'keplr-btn', disabled: k.busy });
    /* On a phone the address gives way to the wallet icon. The LED still says whether Keplr holds this lane. */
    const narrow = window.matchMedia('(max-width:640px)').matches;
    return ob(k.address.slice(0, 9) + '…' + k.address.slice(-4), { act: 'keplr', mono: true, led: k.added === (S.lane && S.lane.id) || !S.lane ? 'live' : 'warn', id: 'keplr-btn', icon: narrow ? 'wallet' : undefined, iconOnly: narrow, cls: 'oceanbtn--account' });
  }

  function topbar() {
    return '<div class="topbar-in">'
      + '<a class="brand" href="#/" aria-label="Pledge Explorer home"><span class="brandmark"></span><span class="name">Pledge</span> <span class="lite">Explorer</span></a>'
      + '<button type="button" class="laneplate' + (S.lane ? '' : ' laneplate--all') + '" data-act="lanes" aria-haspopup="dialog" aria-expanded="' + (S.pop === 'lanes') + '" title="Switch lane">'
      + (S.lane ? U.esc(S.lane.name) + '<span>· ' + U.esc(S.lane.tag) + '</span>' : 'All lanes') + U.icon('down') + '</button>'
      + '<nav class="topnav" aria-label="Pledgeway sites">'
      + '<a href="https://join.pledge.pfc.zone/" target="_blank" rel="noopener noreferrer">Join a network' + U.icon('out') + '</a>'
      + '<a href="https://join.pledge.pfc.zone/liquid-staking/" target="_blank" rel="noopener noreferrer">Liquid staking' + U.icon('out') + '</a>'
      + '<a href="https://github.com/PFC-Validator/pledge-ping-pub" target="_blank" rel="noopener noreferrer">Source' + U.icon('out') + '</a>'
      + '</nav>'
      + '<div class="topbar-ctl">'
      + ob('Search blocks, transactions, accounts', { act: 'search', icon: 'search', cls: 'searchbtn', title: 'Search (' + S.kbd + ')' }).replace('class="bt"', 'class="bt ph"').replace('<span class="bt ph">Search blocks, transactions, accounts</span>', '<span class="bt ph">Search height, hash or address</span><span class="kbd">' + S.kbd + '</span>')
      + ob('Language', { act: 'lang', icon: 'globe', cls: 'oceanbtn--icon oceanbtn--ghost', iconOnly: true, title: 'Language', expanded: S.pop === 'lang' })
      + keplrButton()
      + ob(document.documentElement.getAttribute('data-theme') === 'paper' ? 'Use the ocean theme' : 'Use the paper theme', { act: 'theme', icon: document.documentElement.getAttribute('data-theme') === 'paper' ? 'moon' : 'sun', cls: 'oceanbtn--icon oceanbtn--ghost', iconOnly: true })
      + '</div></div>';
  }

  function rail() {
    const cur = S.lane ? S.lane.id : '';
    const tabs = D.lanes.map((l) => {
      const live = l.status === 'live';
      return '<a class="lanetab" href="#/' + l.slug + '"' + (l.id === cur ? ' aria-current="page"' : '') + '>' + U.led(live ? 'live' : 'idle')
        + '<span>' + U.esc(l.name) + '</span><span class="lt">· ' + U.esc(l.tag) + '</span>'
        + (live ? '<span class="h" data-live="head:' + l.id + '">' + U.n(S.sim.heads[l.id]) + '</span>' : '<span class="lt">Launch pending</span>') + '</a>';
    }).join('');
    const l = S.lane;
    const end = l && l.status === 'live'
      ? '<button type="button" class="endpoint" data-act="endpoint" aria-label="RPC endpoint">' + U.status('live', 'Synced') + '<span class="mono">' + U.esc(U.host(l.rpc[S.endpoint[l.id]].url)) + '</span><span>· ' + l.rpc[S.endpoint[l.id]].ms + ' ms</span>' + U.icon('down') + '</button>'
      : '<span class="rail-note">2 of 3 lanes live</span>';
    return '<div class="rail-in"><div class="rail-tabs" role="navigation" aria-label="Lanes">' + tabs + '</div><div class="rail-end">' + end + '</div></div>';
  }

  function tabs() {
    const l = S.lane;
    if (!l) return '';
    const map = { validator: 'staking', proposal: 'governance', block: 'blocks', tx: 'transactions' };
    const items = D.modules.filter((m) => !m.lanes || (l.xluna && m.lanes.indexOf(l.id) > -1)).map((m) => {
      const on = (map[S.view] || S.view) === m.id;
      const off = l.status !== 'live' && m.id !== 'overview';
      return off ? '<span class="tab" aria-disabled="true">' + m.label + '</span>'
        : '<a class="tab" href="#/' + l.slug + '/' + m.id + '"' + (on ? ' aria-current="page"' : '') + '>' + m.label + '</a>';
    }).join('');
    return '<div class="tabs-in" role="navigation" aria-label="' + U.esc(l.name) + ' modules">' + items + '</div>';
  }

  function footer() {
    return '<a class="brand" href="#/"><span class="brandmark"></span>Pledgeway</a>'
      + '<span class="footer-line"><b>P</b>ractical <b>f</b>inance, <b>c</b>arefully operated.</span>'
      + '<span class="spacer"></span>'
      + '<a href="https://github.com/PFC-Validator/pledge-ping-pub/blob/master/LICENSE" target="_blank" rel="noopener noreferrer">License</a>'
      + '<a href="https://github.com/PFC-Validator/pledge-ping-pub" target="_blank" rel="noopener noreferrer">GitHub</a>'
      + '<button type="button" class="linklike" data-act="about">What is real?</button>'
      + '<span>Clickable prototype. Lane and validator figures: snapshot of 9 Dec 2026, 16:52 UTC.</span>';
  }

  function preview() {
    const on = (v) => (v === S.preview ? ' selected' : '');
    const acts = [['none', 'Keplr not installed'], ['installed', 'Keplr installed, no Pledge network'], ['added-v1', 'Added from Pledge v1'], ['connected-v1', 'Connected on Pledge v1'], ['added-v2', 'Added from Pledge v2'], ['connected-v2', 'Connected on Pledge v2']];
    return '<span class="preview-label">Prototype</span><label class="sr-only" for="px-keplr">Keplr: use the extension, or act out a state</label><select id="px-keplr">'
      + (S.k.realDetected ? '<option value="real"' + on('real') + '>Keplr extension</option>' : '')
      + '<optgroup label="Act out, without Keplr">' + acts.map((o) => '<option value="' + o[0] + '"' + on(o[0]) + '>' + o[1] + '</option>').join('') + '</optgroup></select>'
      + '<button type="button" class="oceanbtn oceanbtn--ghost" data-act="about">What is real?</button>';
  }

  /* ---------- routing ---------- */

  function parse() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (!parts.length) return { view: 'lineage' };
    const lane = D.lanes.find((l) => l.slug === parts[0] || l.id === parts[0]);
    if (!lane) return { view: 'notfound' };
    const view = parts[1] || 'overview', param = parts.slice(2).join('/');
    /* A list path with something after it opens the matching detail page: staking/1, governance/4863, blocks/24074916, transactions/<hash>. */
    return { lane: lane.id, view: param && DETAIL[view] ? DETAIL[view] : view, param: param };
  }

  const DETAIL = { staking: 'validator', governance: 'proposal', blocks: 'block', transactions: 'tx' };

  function pageTitle() {
    if (!S.lane) return 'Lineage · Pledge Explorer';
    const lane = S.lane.name + ' · ';
    if (S.view === 'validator') { const v = D.validators[Number(S.param) - 1]; return lane + (v ? v.moniker : 'Validator') + ' · Pledge Explorer'; }
    if (S.view === 'proposal') return lane + 'Proposal #' + S.param + ' · Pledge Explorer';
    if (S.view === 'block') return lane + 'Block ' + U.n(Number(S.param)) + ' · Pledge Explorer';
    if (S.view === 'tx') return lane + 'Transaction ' + S.param.slice(0, 12) + '… · Pledge Explorer';
    const mod = D.modules.filter((x) => x.id === S.view)[0];
    return lane + (S.view === 'account' ? 'Account' : mod ? mod.label : S.view.charAt(0).toUpperCase() + S.view.slice(1)) + ' · Pledge Explorer';
  }

  /* The shell carries the lane: its ground, the favicon and the browser chrome colour, so two lanes in two tabs never look alike. */
  function laneShell() {
    const root = document.documentElement;
    if (S.lane) root.setAttribute('data-lane', S.lane.id); else root.removeAttribute('data-lane');
    const cs = getComputedStyle(root), ground = cs.getPropertyValue('--shell').trim(), mark = cs.getPropertyValue('--lane').trim();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="' + ground + '"/><path d="M16 50V14h18c9 0 15 5 15 13s-6 13-15 13H25" fill="none" stroke="' + mark + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="m35 37 16 16-12-4-9 6Z" fill="#f2a65a"/></svg>';
    $('#favicon').setAttribute('href', 'data:image/svg+xml,' + encodeURIComponent(svg));
    $('#theme-color').setAttribute('content', ground);
  }

  function renderView() {
    const fn = V[S.view] || V.notfound;
    return fn(S);
  }

  function render(scroll) {
    const r = parse();
    S.lane = r.lane ? L[r.lane] : null;
    S.view = V[r.view] ? r.view : 'notfound';
    S.param = r.param || '';
    laneShell();
    S.now = Date.now();
    $('#topbar').innerHTML = topbar();
    $('#rail').innerHTML = rail();
    $('#tabs').innerHTML = tabs();
    $('#main').innerHTML = renderView();
    $('#footer').innerHTML = footer();
    $('#preview').innerHTML = preview();
    document.title = pageTitle();
    if (scroll) window.scrollTo(0, 0);
  }

  /* ---------- live ticker ---------- */

  function tick() {
    S.now = Date.now();
    D.lanes.filter((l) => l.status === 'live').forEach((l) => {
      const id = l.id, h = ++S.sim.heads[id];
      S.sim.last[id] = S.now;
      S.sim.recent[id].unshift(makeBlock(id, h, S.now));
      if (S.sim.recent[id].length > 48) S.sim.recent[id].pop();
    });
    $$('[data-live^="head:"]').forEach((el) => {
      const id = el.getAttribute('data-live').split(':')[1];
      el.textContent = U.n(S.sim.heads[id]);
      el.classList.remove('is-new');
      void el.offsetWidth;
      el.classList.add('is-new');
    });
    $$('.rail .led--live').forEach((el) => { el.classList.remove('is-pulse'); void el.offsetWidth; el.classList.add('is-pulse'); });
    const live = $$('[data-frag]', $('#main'));
    if (live.length) {
      const tpl = document.createElement('template');
      tpl.innerHTML = renderView();
      live.forEach((el) => {
        const next = tpl.content.querySelector('[data-frag="' + el.getAttribute('data-frag') + '"]');
        if (next) el.innerHTML = next.innerHTML;
      });
    }
  }

  setInterval(tick, BT);
  setInterval(() => { S.now = Date.now(); $$('time[data-age]').forEach((el) => { el.textContent = U.ago(S.now - Number(el.getAttribute('data-age'))); }); }, 1000);

  /* ---------- overlays ---------- */

  let popEl = null, popAnchor = null, lastFocus = null;

  function closePop() {
    if (popEl) { popEl.remove(); popEl = null; }
    S.pop = '';
    $$('#topbar [aria-expanded="true"]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  }

  function openPop(anchor, html, name, align) {
    closeOverlays();
    lastFocus = document.activeElement;
    popEl = document.createElement('div');
    popEl.className = 'pop';
    popEl.setAttribute('role', 'dialog');
    popEl.innerHTML = html;
    $('#overlay-root').appendChild(popEl);
    const r = anchor.getBoundingClientRect(), w = popEl.offsetWidth;
    let left = align === 'start' ? r.left : r.right - w;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    popEl.style.top = (r.bottom + 6) + 'px';
    popEl.style.left = left + 'px';
    S.pop = name;
    $$('#topbar [aria-expanded="true"]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
    anchor.setAttribute('aria-expanded', 'true');
    const first = popEl.querySelector('button, a');
    if (first) first.focus();
  }

  function togglePop(anchor, html, name, align) {
    if (S.pop === name) { closePop(); render(); return; }
    closePop();
    openPop(anchor, html, name, align);
  }

  let scrimEl = null;
  function openScrim(html, cls) {
    closeOverlays();
    lastFocus = document.activeElement;
    scrimEl = document.createElement('div');
    scrimEl.className = 'scrim' + (cls ? ' ' + cls : '');
    scrimEl.innerHTML = html;
    $('#overlay-root').appendChild(scrimEl);
    const first = scrimEl.querySelector('input, button, a');
    if (first) first.focus();
  }
  function closeOverlays() {
    closePop();
    if (scrimEl) { scrimEl.remove(); scrimEl = null; }
  }

  let toastEl = null, toastTimer = 0;
  /* kind is 'ok' (the default), 'warn' or 'info', and sets the icon. The timer is kept so a new message is not
     removed by the one it replaced. */
  function toast(msg, kind) {
    if (toastEl) toastEl.remove();
    clearTimeout(toastTimer);
    toastEl = document.createElement('div');
    toastEl.className = 'toast toast--' + (kind || 'ok');
    toastEl.setAttribute('role', kind === 'warn' ? 'alert' : 'status');
    toastEl.innerHTML = U.icon(kind === 'warn' ? 'alert' : kind === 'info' ? 'info' : 'check') + U.esc(msg);
    document.body.appendChild(toastEl);
    toastTimer = setTimeout(() => { if (toastEl) { toastEl.remove(); toastEl = null; } }, 2600);
  }

  function copyText(text, msg) {
    const done = () => toast(msg || 'Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
    else done();
  }

  /* ---------- search ---------- */

  function searchItems(q) {
    const lane = S.lane && S.lane.status === 'live' ? S.lane : L.v1, base = '#/' + lane.slug;
    q = q.trim();
    const out = [];
    if (/^\d+$/.test(q)) out.push(['Block', 'Block #' + U.n(Number(q)), base + '/blocks/' + q]);
    if (/^[A-Fa-f0-9]{64}$/.test(q)) out.push(['Transaction', q.slice(0, 14) + '…' + q.slice(-6), base + '/transactions/' + q.toUpperCase()]);
    if (/^terra1[a-z0-9]{38,60}$/.test(q)) out.push(['Account', q.slice(0, 12) + '…' + q.slice(-4), base + '/account/' + q]);
    const s = q.toLowerCase();
    D.lanes.forEach((l) => { if ((l.name + ' ' + l.tag).toLowerCase().indexOf(s) > -1) out.push(['Lane', l.name + ' · ' + l.tag, '#/' + l.slug]); });
    VS.forEach((v) => { if (v.moniker.toLowerCase().indexOf(s) > -1) out.push(['Validator', v.moniker, base + '/staking/' + v.rank]); });
    D.proposals.forEach((p) => { if ((p.title + ' #' + p.id).toLowerCase().indexOf(s) > -1) out.push(['Proposal', '#' + p.id + ' · ' + p.title, base + '/governance/' + p.id]); });
    return out.slice(0, 8);
  }

  function openSearch() {
    openScrim('<div class="dialog" role="dialog" aria-modal="true" aria-label="Search"><div class="dialog-input">' + U.icon('search')
      + '<input id="q" type="text" autocomplete="off" spellcheck="false" placeholder="Block height, transaction hash, address, validator or proposal" aria-label="Search"><span class="kbd">esc</span></div>'
      + '<div class="dialog-list" id="q-results"></div></div>', 'scrim--top');
    const input = $('#q'), list = $('#q-results');
    const paint = () => {
      const items = searchItems(input.value);
      list.innerHTML = items.length ? items.map((it) => '<a class="dialog-item" href="' + it[2] + '"><span class="kind">' + it[0] + '</span><span class="grow">' + U.esc(it[1]) + '</span>' + U.icon('right') + '</a>').join('')
        : '<p class="dim dialog-note">Nothing matches. Try a height, a hash, an address or a validator name.</p>';
    };
    paint();
    input.addEventListener('input', paint);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const first = list.querySelector('a'); if (first) { location.hash = first.getAttribute('href').slice(1); closeOverlays(); } }
      if (e.key === 'ArrowDown') { const first = list.querySelector('a'); if (first) { e.preventDefault(); first.focus(); } }
    });
  }

  /* ---------- Keplr ---------- */

  function chainInfo(l) {
    const coin = { coinDenom: 'LUNA', coinMinimalDenom: 'uluna', coinDecimals: 6 };
    return {
      chainId: D.CHAIN_ID, chainName: l.name + ' · ' + l.tag,
      rpc: l.rpc[0].url, rest: l.rest[0],
      /* The link carries the lane in its path. Keplr hands it back to a page, and keeps the RPC to itself. */
      explorers: { txPage: location.origin + location.pathname + '#/' + l.slug + '/transactions/{txHash}' },
      bip44: { coinType: 330 },
      bech32Config: { bech32PrefixAccAddr: 'terra', bech32PrefixAccPub: 'terrapub', bech32PrefixValAddr: 'terravaloper', bech32PrefixValPub: 'terravaloperpub', bech32PrefixConsAddr: 'terravalcons', bech32PrefixConsPub: 'terravalconspub' },
      currencies: [coin],
      feeCurrencies: [Object.assign({ gasPriceStep: { low: 0.015, average: 0.025, high: 0.03 } }, coin)],
      stakeCurrency: coin,
      features: ['ibc-go', 'ibc-transfer', 'no-legacy-stdTx']
    };
  }

  /* Keplr keeps its endpoints to itself: the chain info it hands back to a page has rpc and rest set to undefined
     (ChainInfoWithoutEndpoints). The name and the explorer link this site sets when adding a lane do come back, so they
     tell which lane's entry Keplr holds, including an entry added from another tab or host. */
  function laneFromChainInfo(info) {
    if (!info || info.chainId !== D.CHAIN_ID) return null;
    const text = [info.chainName, info.walletUrl, info.walletUrlForStaking, info.explorers && info.explorers.txPage].filter(Boolean).join('\n');
    const byLink = /pledge-(\d+)(?![\d-])/i.exec(text);
    if (byLink && L['v' + byLink[1]]) return L['v' + byLink[1]];
    const named = D.lanes.filter((l) => text.indexOf(l.name) > -1);
    return named.length === 1 ? named[0] : null;
  }
  /* The lane Keplr's entry was added as, null for an entry this site cannot place, or undefined when the extension
     does not let a page read the entry. */
  async function keplrHeldLane(ext) {
    if (!ext || typeof ext.getChainInfoWithoutEndpoints !== 'function') return undefined;
    try {
      const info = await ext.getChainInfoWithoutEndpoints(D.CHAIN_ID);
      S.k.entry = (info && info.chainName) || '';
      return laneFromChainInfo(info);
    } catch (err) { return undefined; }
  }

  const sharedNote = '<div class="pop-note">' + U.icon('alert') + '<span>All Pledge lanes share chain-id <span class="mono">' + D.CHAIN_ID + '</span>. Keplr keeps one network per chain-id, so the first lane you add is the one it keeps.</span></div>';

  /* Keplr keeps one network per chain-id, and every lane shares one, so it can hold only one lane. */
  function keplrPop() {
    const k = S.k, target = S.lane && S.lane.status === 'live' ? S.lane : null;
    const wrap = (title, sub, body, foot) => '<div class="pop-h"><div class="pop-title">' + title + '</div>' + (sub ? '<div class="pop-sub">' + sub + '</div>' : '') + '</div>' + body + foot;
    if (!k.installed) {
      return wrap('Keplr is not installed', 'Pledge Explorer connects through the Keplr browser extension.',
        '<div class="pop-b">' + U.kv([['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>'], ['Coin type', '<span class="mono">330</span>'], ['Address prefix', '<span class="mono">terra</span>']]) + '</div>',
        '<div class="pop-foot"><a class="btn btn--primary" href="https://www.keplr.app/" target="_blank" rel="noopener noreferrer">Install Keplr' + U.icon('out') + '</a></div>');
    }
    if (!k.added) {
      return wrap('Connect Keplr', 'Keplr holds no Pledge network yet. Add one lane to start.',
        '<div class="pop-list">' + D.lanes.filter((l) => l.status === 'live').map((l) => '<div class="pop-row">' + U.led('live') + '<span class="grow">' + l.name + ' · ' + l.tag + '</span>' + U.btn('Add', { act: 'keplr-add', data: 'data-lane="' + l.id + '"', cls: 'btn--sm btn--primary' }) + '</div>').join('') + '</div>', sharedNote);
    }
    const unknown = !L[k.added], held = L[k.added], elsewhere = target && !unknown && target.id !== held.id;
    const body = '<div class="pop-b">' + U.kv([
      ['Keplr entry', unknown ? U.status('warn', 'Lane not known here') : U.status('live', held.name)],
      ...(k.address ? [['Address', '<span class="mono">' + k.address.slice(0, 14) + '…</span>']] : []),
      ...(k.address && !k.real ? [['Balance', '<span class="mono">1,204.553221 LUNA</span> ' + U.chip('warn', 'Sample')]] : []),
      ['Chain ID', '<span class="mono">' + D.CHAIN_ID + '</span>']
    ]) + '</div>';
    const unknownNote = unknown ? '<div class="pop-note">' + U.icon('alert') + '<span>Keplr holds one network for chain-id <span class="mono">' + D.CHAIN_ID + '</span>' + (k.entry ? ' named <b>' + U.esc(k.entry) + '</b>' : '') + ', and that name is not a Pledge lane. Keplr does not share the RPC address it stores. Check it in Keplr under Settings, then Networks.</span></div>' : '';
    /* The lane is read from the entry's name. Say so, since a reader may expect the page to know the RPC address. */
    const readNote = '<div class="pop-note pop-note--info">' + U.icon('info') + '<span>Keplr does not share the RPC address it uses. The lane is read from the entry’s name, set when the network was added.</span></div>';
    const switchNote = elsewhere ? '<div class="pop-note">' + U.icon('alert') + '<span>All Pledge lanes share chain-id <span class="mono">' + D.CHAIN_ID + '</span>, and Keplr keeps one network per chain-id. Switching replaces the ' + U.esc(held.name) + ' entry, and Keplr asks you to approve the new one.</span></div>' : '';
    if (!k.address) {
      return wrap(unknown ? 'Connect to the Pledge network in Keplr' : 'Keplr holds ' + held.name, 'The network is in Keplr. Allow this site to read your address.', body,
        '<div class="pop-foot">' + U.btn('Connect', { act: 'keplr-connect', cls: 'btn--primary', icon: 'wallet' }) + U.btn('I removed it in Keplr', { act: 'keplr-forget', cls: 'btn--quiet' }) + '</div>');
    }
    const account = '<a class="btn" href="#/' + (target || L.v1).slug + '/account/connected">' + U.icon('wallet') + 'View account</a>'
      + U.btn('Copy address', { act: 'copy', data: 'data-copy="' + k.address + '"', icon: 'copy' })
      + U.btn('Disconnect', { act: 'keplr-disconnect', cls: 'btn--quiet', icon: 'power' });
    if (unknown) {
      return wrap('Connected', k.address.slice(0, 14) + '…', body, unknownNote + '<div class="pop-foot">' + (target ? U.btn('Switch Keplr to ' + target.name, { act: 'keplr-add', data: 'data-lane="' + target.id + '"', cls: 'btn--primary', icon: 'wallet' }) : '') + U.btn('I removed it in Keplr', { act: 'keplr-forget', cls: 'btn--quiet' }) + account + '</div>');
    }
    /* On another lane the account actions stay, beside the way to switch the network Keplr holds. */
    const foot = '<div class="pop-foot">' + (elsewhere ? U.btn('Switch Keplr to ' + target.name, { act: 'keplr-add', data: 'data-lane="' + target.id + '"', cls: 'btn--primary', icon: 'wallet' }) + U.btn('I removed it in Keplr', { act: 'keplr-forget', cls: 'btn--quiet' }) : '') + account + '</div>';
    return wrap('Connected', k.address.slice(0, 14) + '…', body, (elsewhere ? switchNote : readNote) + foot);
  }

  function endpointPop() {
    const l = S.lane, cur = S.endpoint[l.id];
    return '<div class="pop-h"><div class="pop-title">RPC endpoint</div><div class="pop-sub">The explorer reads one RPC per lane. Keplr receives the lane’s REST address separately.</div></div>'
      + '<div class="pop-list">' + l.rpc.map((e, i) => '<div class="pop-row">' + U.status('live', '') + '<span class="grow"><span class="mono">' + U.host(e.url) + '</span><br><span class="dim">' + e.provider + ' · ' + e.ms + ' ms · synced</span></span>' + (i === cur ? U.chip('live', 'In use') : U.btn('Use', { act: 'endpoint-use', data: 'data-i="' + i + '"', cls: 'btn--sm' })) + '</div>').join('') + '</div>'
      + '<div class="pop-note pop-note--info">' + U.icon('info') + '<span>Queries go through <span class="mono">/abci_query</span>, <span class="mono">/tx_search</span> and <span class="mono">/status</span>. The RPC must allow this origin.</span></div>';
  }

  /* The lane switcher. One row per lane, in its own color, with its live head; the last row returns to all lanes. */
  function lanesPop() {
    const cur = S.lane ? S.lane.id : '';
    const rows = D.lanes.map((l) => {
      const live = l.status === 'live';
      return '<a class="pop-row lanemenu-row" href="#/' + l.slug + '" data-lane="' + l.id + '"' + (l.id === cur ? ' aria-current="true"' : '') + '>'
        + '<i class="sw-lane" aria-hidden="true"></i>'
        + '<span class="grow"><span class="lanemenu-name">' + U.esc(l.name) + '</span> <span class="dim">· ' + U.esc(l.tag) + '</span>'
        + '<span class="lanemenu-sub">' + U.led(live ? 'live' : 'idle') + (live ? '<span data-live="head:' + l.id + '">' + U.n(S.sim.heads[l.id]) + '</span>' : '<span>Launch pending</span>') + '</span></span>'
        + (l.id === cur ? U.icon('check') : '') + '</a>';
    }).join('');
    return '<div class="pop-h"><div class="pop-title">Switch lane</div><div class="pop-sub">Each lane keeps its own head, RPC and release. The page takes the lane’s color.</div></div>'
      + '<div class="pop-list">' + rows + '</div>'
      + '<div class="pop-list pop-list--div"><a class="pop-row" href="#/"' + (cur ? '' : ' aria-current="true"') + '>' + U.icon('branch') + '<span class="grow">All lanes · Phoenix lineage</span>' + (cur ? '' : U.icon('check')) + '</a></div>';
  }

  function langPop() {
    return '<div class="pop-h"><div class="pop-title">Language</div><div class="pop-sub">New screens fall back to English until they are translated.</div></div><div class="pop-list">'
      + D.langs.map((x) => '<button type="button" class="pop-row" data-act="set-lang" data-lang="' + x[0] + '" aria-current="' + (S.lang === x[0]) + '">' + x[1] + (S.lang === x[0] ? U.icon('check') : '') + '</button>').join('') + '</div>';
  }

  function about() {
    openScrim('<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="about-t"><div class="dialog-h"><h2 id="about-t">What is real in this prototype</h2></div><div class="dialog-b"><ul>'
      + '<li>' + U.icon('check') + '<span><strong>Real.</strong> Lane definitions, releases, validators, parameters, proposal titles and statuses, IBC channels and Wasm codes, read from the public lanes and join.pledge.pfc.zone on 9 Dec 2026 at 16:52 UTC.</span></li>'
      + '<li>' + U.icon('check') + '<span><strong>Real.</strong> With the Keplr extension installed, Connect and Add to Keplr call the extension. It approves the network and the account, and returns your address. The lane Keplr holds is read from the entry’s name, because Keplr does not share the RPC address.</span></li>'
      + '<li>' + U.icon('alert') + '<span><strong>Sample.</strong> Balances, delegations, rewards and transactions shown for a connected account. The production build reads them from the RPC.</span></li>'
      + '<li>' + U.icon('alert') + '<span><strong>Preview.</strong> Signing walks through the review and stops. The production build signs through Keplr and broadcasts to the lane’s RPC.</span></li>'
      + '<li>' + U.icon('alert') + '<span><strong>Sample.</strong> Transactions, block hashes, and per-validator missed-block counts. The RPC had indexed no transaction since the fork.</span></li>'
      + '<li>' + U.icon('alert') + '<span><strong>Sample.</strong> xLUNA figures follow the worked example in the liquid-staking guide.</span></li>'
      + '<li>' + U.icon('info') + '<span><strong>Simulated.</strong> New blocks arrive on a 5.3 second timer, the lane’s measured block time.</span></li>'
      + '<li>' + U.icon('info') + '<span><strong>Acted out.</strong> Without the extension, the Prototype control acts out each Keplr state. Every message it produces says Preview.</span></li>'
      + '</ul></div><div class="dialog-f">' + U.btn('Close', { act: 'close', cls: 'btn--primary' }) + '</div></div>');
  }

  /* The Keplr mode. "real" calls the extension. An acted-out state stands in for Keplr, and every message it produces
     says Preview. A reload returns to the extension whenever it is installed, so the real flow is never opted out of. */
  function applyMode(v) {
    S.preview = v;
    S.k.real = v === 'real';
    if (S.k.real) {
      S.k.installed = !!window.keplr;
      S.k.added = store.get('px.keplr.added') || null;
      S.k.entry = store.get('px.keplr.entry') || '';
      S.k.address = store.get('px.keplr.address') || null;
      return;
    }
    S.k.installed = v !== 'none';
    const lane = /-(v\d)$/.exec(v);
    S.k.added = lane ? lane[1] : null;
    S.k.entry = lane ? L[lane[1]].name + ' · ' + L[lane[1]].tag : '';
    S.k.address = /connected/.test(v) ? U.addr('connected') : null;
  }

  /* Keplr injects window.keplr from the extension. It can arrive a moment after the page, so wait briefly. */
  function keplrWait(ms) {
    return new Promise((resolve) => {
      const started = Date.now();
      const poll = () => { if (window.keplr || Date.now() - started >= ms) resolve(!!window.keplr); else setTimeout(poll, 100); };
      poll();
    });
  }

  const declined = (err) => !!err && (err.code === 1 || /rejected|declin/i.test(String(err.message || '')));

  /* The real flow. The site asks to connect first. Keplr only fails that when it holds no network with this chain-id,
     and only then is this lane offered. One chain-id serves every lane, so Keplr can hold only one of them, and this
     browser knows which only when it did the adding. */
  async function realKeplr(lane, switchTo) {
    const ext = window.keplr || (await keplrWait(1500) ? window.keplr : null);
    if (!ext) { S.preview = 'none'; applyMode('none'); toast('Keplr is not installed in this browser', 'warn'); render(); return; }
    S.k.busy = true; render();
    const brief = (a) => a.slice(0, 12) + '…';
    try {
      /* Another lane's entry is in Keplr and the reader asked for this one: offer this lane's entry in its place. */
      const swap = !!switchTo && !!lane;
      let offered = false;
      if (swap) {
        toast('Keplr: approve ' + lane.name + ' as the network for this chain-id', 'info');
        await ext.experimentalSuggestChain(chainInfo(lane));
        offered = true;
        await ext.enable(D.CHAIN_ID);
      } else {
        try {
          await ext.enable(D.CHAIN_ID);
        } catch (err) {
          if (declined(err) || !lane) throw err;
          toast('Keplr: approve the network, then allow this site', 'info');
          await ext.experimentalSuggestChain(chainInfo(lane));
          offered = true;
          await ext.enable(D.CHAIN_ID);
        }
      }
      const key = await ext.getKey(D.CHAIN_ID);
      S.k.installed = true;
      S.k.address = key.bech32Address;
      /* What Keplr holds now outranks what this browser remembers from adding it. */
      const held = await keplrHeldLane(ext);
      if (held) S.k.added = held.id;
      else if (offered) S.k.added = lane.id;
      else if (held === null || !S.k.added) S.k.added = 'unknown';
      store.set('px.keplr.added', S.k.added);
      store.set('px.keplr.entry', S.k.entry || '');
      store.set('px.keplr.address', key.bech32Address);
      const connected = ' Connected ' + brief(key.bech32Address);
      if (swap && held && held.id !== lane.id) toast('Keplr kept its ' + held.name + ' entry. Remove it in Keplr (Settings, then Networks), then add ' + lane.name + ' here.', 'warn');
      else if (swap && held) toast('Keplr now holds ' + lane.name + '.' + connected);
      else if (swap) toast('Asked Keplr to hold ' + lane.name + '. This Keplr does not let a page read the entry back.' + connected, 'info');
      else if (offered) toast(lane.name + ' added to Keplr.' + connected);
      else toast('Connected ' + brief(key.bech32Address));
    } catch (err) {
      if (!lane && !declined(err)) {
        S.k.added = null; S.k.address = null;
        store.set('px.keplr.added', ''); store.set('px.keplr.address', '');
        toast('Keplr holds no Pledge network any more. Add one lane to start.', 'warn');
      } else {
        toast(declined(err) ? 'Keplr declined the request. Nothing was added.' : 'Keplr: ' + (err && err.message ? err.message : 'request failed'), 'warn');
      }
    }
    S.k.busy = false; render();
  }

  async function keplrAdd(laneId) {
    const lane = L[laneId];
    if (!lane || lane.status !== 'live') return;
    closeOverlays();
    if (S.k.real) return realKeplr(lane, !!S.k.added && S.k.added !== laneId);
    if (S.k.added && S.k.added !== laneId) { applyMode('connected-' + laneId); toast('Preview: Keplr now holds ' + lane.name); render(); return; }
    applyMode('added-' + laneId);
    toast('Preview: ' + lane.name + ' added to Keplr');
    setTimeout(() => { applyMode('connected-' + laneId); toast('Preview: connected ' + S.k.address.slice(0, 12) + '…'); render(); }, 900);
    render();
  }

  async function keplrConnect() {
    const target = S.lane && S.lane.status === 'live' ? S.lane : null;
    /* Keplr holds no Pledge network yet. On a lane the network is added first, in Keplr and in the preview alike.
       Anywhere else the reader picks the lane to add. */
    if (!S.k.added) {
      if (target) return keplrAdd(target.id);
      closePop(); openPop($('#keplr-btn'), keplrPop(), 'keplr'); return;
    }
    closeOverlays();
    if (S.k.real) return realKeplr(target);
    applyMode('connected-' + S.k.added);
    toast('Preview: connected ' + S.k.address.slice(0, 12) + '…');
    render();
  }

  /* ---------- signing drawer ---------- */

  const KIND = {
    delegate: { label: 'Delegate', verb: 'delegate', needsAmount: true },
    redelegate: { label: 'Redelegate', verb: 'redelegate to', needsAmount: true },
    undelegate: { label: 'Undelegate', verb: 'undelegate from', needsAmount: true },
    withdraw: { label: 'Withdraw rewards', verb: 'withdraw rewards from', needsAmount: false },
    vote: { label: 'Vote', verb: 'vote on', needsAmount: false }
  };
  const GAS = { delegate: [148231, 200000], redelegate: [157040, 200000], undelegate: [146011, 200000], withdraw: [112481, 160000], vote: [60271, 90000] };
  const FEES = [['Low', 0.015], ['Average', 0.025], ['High', 0.03]];
  let sign = null;

  function signTarget(st) {
    const l = S.lane;
    if (st.kind === 'vote') { const p = D.proposals.find((x) => x.id === st.ctx.proposal); return '<div class="li li--flush"><span class="li-main"><span class="li-title">#' + p.id + ' · ' + U.esc(p.title) + '</span><span class="li-sub">Voting ends in ' + U.left(Date.parse(p.votingEnd) - S.now) + '</span></span></div>'; }
    const v = VS[st.ctx.rank - 1];
    return '<div class="li li--flush">' + U.who(v, 'Commission ' + U.pct(v.commission, 1) + ' · rank ' + v.rank + ' of 7 on ' + l.name) + '<span class="li-side">' + U.status('live', 'Active') + '</span></div>';
  }

  function signBody(st) {
    const l = S.lane, k = S.k, def = KIND[st.kind], mismatch = k.added !== l.id;
    const steps = ['Review', 'Keplr signature', 'Broadcast', 'Included in a block'].map((s, i) => '<div class="step ' + (i < st.step ? 'is-done' : i === st.step ? 'is-now' : 'is-next') + '"><span class="step-dot"></span><div><div class="step-title">' + s + '</div></div></div>').join('');
    /* Both modes end here. Nothing is signed, with or without the extension. */
    if (st.step === 3) {
      return steps + '<div class="empty empty--tight">' + U.icon('check')
        + '<p class="empty-title">End of the preview</p><p>Nothing was signed or sent. The production build signs this through Keplr and broadcasts it to <span class="mono">' + U.host(l.rpc[0].url) + '</span> for ' + U.esc(l.name) + '.</p></div>';
    }
    const gas = GAS[st.kind], fee = FEES[st.fee][1];
    const feeLuna = (gas[0] * fee) / 1e6;
    const amount = parseFloat(st.amount);
    const valid = !def.needsAmount || (amount > 0 && amount <= D.account.available);
    const canSign = valid && (!mismatch || st.ack);
    let form = '';
    if (def.needsAmount) {
      form += '<div class="field"><label for="sign-amount">Amount, LUNA</label><div class="input-wrap"><input class="input" id="sign-amount" type="number" inputmode="decimal" min="0" step="0.000001" value="' + U.esc(st.amount) + '" placeholder="0.00">' + U.btn('Max', { act: 'sign-max', cls: 'btn--sm btn--quiet' }) + '</div><span class="hint">' + ('Sample balance ' + U.n(D.account.available) + ' LUNA. The production build reads your balance from the RPC.' + (st.kind === 'undelegate' ? ' Undelegating takes 21 days to return.' : '')) + '</span></div>';
    } else if (st.kind === 'vote') {
      form += '<div class="field"><span class="field-label">Option</span><div class="seg">' + ['Yes', 'No', 'No with veto', 'Abstain'].map((o) => '<button type="button" data-act="sign-option" data-option="' + o + '" aria-pressed="' + (st.option === o) + '">' + o + '</button>').join('') + '</div></div>';
    }
    return steps + signTarget(st) + form
      + '<div class="lanebox">' + U.led(mismatch ? 'warn' : 'live') + '<div class="lanebox-text"><b>Signing on ' + U.esc(l.name) + ' · ' + U.esc(l.tag) + '</b><span>Broadcast to ' + U.host(l.rpc[S.endpoint[l.id]].url) + '</span></div></div>'
      + (mismatch ? '<div class="pop-note pop-note--flush">' + U.icon('alert') + '<span>' + (L[k.added] ? 'Keplr holds ' + U.esc(L[k.added].name) + '. Both lanes share one chain-id, so Keplr cannot tell them apart and will show ' + L[k.added].name + ' balances.' : 'Keplr’s entry for this chain-id is not one this site can place, so the lane it points to is unknown here.') + ' This signature is only safe because the explorer, not Keplr, chooses where to broadcast.</span></div><label class="check"><input type="checkbox" id="sign-ack"' + (st.ack ? ' checked' : '') + '><span>I understand this is broadcast to ' + U.esc(l.name) + (L[k.added] ? ', not the lane Keplr holds' : '') + '.</span></label>' : '')
      + '<div class="pop-note pop-note--flush pop-note--info">' + U.icon('info') + '<span><b>Preview.</b> This prototype stops at the review. Nothing is signed or sent.</span></div>'
      + '<div class="field"><span class="field-label">Fee</span><div class="seg">' + FEES.map((f, i) => '<button type="button" data-act="sign-fee" data-i="' + i + '" aria-pressed="' + (st.fee === i) + '">' + f[0] + '</button>').join('') + '</div></div>'
      + U.kv([['Gas', '<span class="mono">' + U.n(gas[0]) + '</span>'], ['Gas price', '<span class="mono">' + fee.toFixed(3) + ' uluna</span>'], ['Fee', '<span class="mono">' + feeLuna.toFixed(6) + ' LUNA</span>']].concat(st.kind === 'vote' ? [] : [['Unbonding', st.kind === 'undelegate' ? '21 days' : '<span class="dim">Applies when you unstake</span>']]));
  }

  function signFoot(st) {
    if (st.step === 3) return U.btn('Done', { act: 'close', cls: 'btn--primary' });
    if (st.step > 0) return U.btn('Close', { act: 'close', cls: 'btn--quiet' });
    const ok = signCanConfirm(st);
    return U.btn('Cancel', { act: 'close', cls: 'btn--quiet' }) + U.btn('Preview the rest', { act: 'sign-confirm', cls: 'btn--primary', icon: 'wallet', disabled: !ok });
  }
  function signCanConfirm(st) {
    const def = KIND[st.kind], amount = parseFloat(st.amount), mismatch = S.k.added !== S.lane.id;
    return (!def.needsAmount || (amount > 0 && amount <= D.account.available)) && (!mismatch || st.ack);
  }

  function paintDrawer() {
    const b = $('.drawer-b'), f = $('.drawer-f');
    if (!b || !sign) return;
    b.innerHTML = signBody(sign);
    f.innerHTML = signFoot(sign);
  }

  function openSign(kind, ctx) {
    const def = KIND[kind];
    if (!def) return;
    if (!S.k.installed || !S.k.address) { toast('Connect Keplr to ' + def.verb.replace(' to', '').replace(' from', '') + ' on ' + S.lane.name); $('#keplr-btn').dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
    sign = { kind, ctx: ctx || {}, step: 0, fee: 1, option: 'Yes', amount: '', ack: false, tx: null };
    openScrim('<aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="sign-t"><div class="drawer-h"><h2 id="sign-t">' + def.label + '</h2>' + U.chip('warn', 'Preview') + U.btn('Close', { act: 'close', icon: 'close', cls: 'btn--icon btn--quiet', iconOnly: true }) + '</div><div class="drawer-b"></div><div class="drawer-f"></div></div>', 'scrim--right');
    paintDrawer();
  }

  function signConfirm() {
    if (!signCanConfirm(sign)) return;
    const st = sign, l = S.lane;
    st.step = 1;
    paintDrawer();
    const input = $('#sign-amount');
    if (input) input.blur();
    setTimeout(() => { st.step = 2; paintDrawer(); }, 1000);
    /* No transaction is made up and none is added to a list. The preview ends where the production build would sign. */
    setTimeout(() => {
      toast('Preview: nothing was signed or sent');
      st.step = 3;
      paintDrawer();
    }, 2200);
  }

  /* ---------- events ---------- */

  document.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (!act) {
      if (popEl && !e.target.closest('.pop')) closePop();
      if (scrimEl && e.target === scrimEl) closeOverlays();
      return;
    }
    if (popEl && !act.closest('.pop') && !act.closest('#topbar') && act.getAttribute('data-act') !== 'search') closePop();
    const name = act.getAttribute('data-act');
    switch (name) {
      case 'copy': copyText(act.getAttribute('data-copy'), act.getAttribute('data-msg') || 'Copied'); break;
      case 'search': openSearch(); break;
      case 'keplr': togglePop(act, keplrPop(), 'keplr'); break;
      case 'keplr-add': keplrAdd(act.getAttribute('data-lane') || (S.lane && S.lane.id)); break;
      case 'keplr-connect': keplrConnect(); break;
      case 'keplr-disconnect': S.k.address = null; store.set('px.keplr.address', ''); closeOverlays(); toast('Disconnected'); render(); break;
      case 'keplr-forget': S.k.added = null; S.k.address = null; S.k.entry = ''; store.set('px.keplr.added', ''); store.set('px.keplr.entry', ''); store.set('px.keplr.address', ''); toast('Keplr holds no Pledge network. Add this lane.'); render(); break;
      case 'endpoint': togglePop(act, endpointPop(), 'endpoint'); break;
      case 'lanes': togglePop(act, lanesPop(), 'lanes', 'start'); break;
      case 'endpoint-use': S.endpoint[S.lane.id] = Number(act.getAttribute('data-i')); closePop(); toast('Now reading ' + U.host(S.lane.rpc[S.endpoint[S.lane.id]].url)); render(); break;
      case 'lang': togglePop(act, langPop(), 'lang'); break;
      case 'set-lang': {
        const code = act.getAttribute('data-lang');
        S.lang = code;
        document.documentElement.lang = code;
        closePop();
        const label = D.langs.find((x) => x[0] === code)[1];
        toast(code === 'en' ? 'English' : label + ' selected. New screens fall back to English until they are translated.');
        break;
      }
      case 'theme': {
        const next = document.documentElement.getAttribute('data-theme') === 'paper' ? 'ocean' : 'paper';
        document.documentElement.setAttribute('data-theme', next);
        store.set('px.theme', next);
        render();
        break;
      }
      case 'tab': S.tabs[act.getAttribute('data-view')] = act.getAttribute('data-tab'); render(); break;
      case 'sign': openSign(act.getAttribute('data-kind'), { rank: Number(act.getAttribute('data-rank')), proposal: Number(act.getAttribute('data-proposal')) }); break;
      case 'sign-confirm': signConfirm(); break;
      case 'sign-max': sign.amount = String(D.account.available); paintDrawer(); break;
      case 'sign-fee': sign.fee = Number(act.getAttribute('data-i')); paintDrawer(); break;
      case 'sign-option': sign.option = act.getAttribute('data-option'); paintDrawer(); break;
      case 'about': about(); break;
      case 'close': closeOverlays(); break;
      default: break;
    }
  });

  document.addEventListener('input', (e) => {
    if (!sign) return;
    if (e.target.id === 'sign-amount') { sign.amount = e.target.value; const f = $('.drawer-f'); if (f) f.innerHTML = signFoot(sign); }
    if (e.target.id === 'sign-ack') { sign.ack = e.target.checked; const f = $('.drawer-f'); if (f) f.innerHTML = signFoot(sign); }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'px-keplr') { applyMode(e.target.value); render(); }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (scrimEl) closeOverlays(); else openSearch(); return; }
    if (e.key === 'Escape') { closeOverlays(); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  });
  window.addEventListener('resize', closePop);
  window.addEventListener('scroll', closePop, true);
  window.addEventListener('hashchange', () => { closeOverlays(); render(true); });

  /* The extension is the default whenever it is present. Acting a state out lasts for the page, not for the browser. */
  function detectKeplr() {
    S.k.realDetected = !!window.keplr;
    S.preview = window.keplr ? 'real' : 'none';
  }
  window.addEventListener('keplr_keystorechange', () => { if (S.k.real && window.keplr) realKeplr(null); });

  const theme = store.get('px.theme');
  if (theme === 'paper' || theme === 'ocean') document.documentElement.setAttribute('data-theme', theme);
  detectKeplr();
  applyMode(S.preview);
  render(true);
  if (!S.k.realDetected) keplrWait(2500).then((found) => { if (found) { detectKeplr(); applyMode(S.preview); render(); } });
})();
