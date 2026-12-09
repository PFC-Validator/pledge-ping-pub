/* Shared rendering helpers for the Pledge Explorer prototype. */
window.PX = window.PX || {};
(function () {
  'use strict';
  const D = PX.data;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = (v) => Math.round(v).toLocaleString('en-US');
  const pct = (v, d) => Number(v).toFixed(d == null ? 2 : d) + '%';
  const f1 = (v) => Number(v).toFixed(1);
  const host = (u) => { try { return new URL(u).host; } catch (e) { return u; } };

  // Deterministic sample identifiers, stable between renders.
  function hex64(seed) {
    let h = 2166136261;
    const out = [];
    for (let k = 0; k < 8; k++) {
      for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i) + k * 31; h = Math.imul(h, 16777619) >>> 0; }
      out.push(('00000000' + h.toString(16)).slice(-8));
    }
    return out.join('').toUpperCase();
  }
  const word = (seed, len) => {
    const abc = 'abcdefghjkmnpqrstuvwxyz023456789';
    let h = 2166136261, s = '';
    while (s.length < len) {
      for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      s += abc[h % abc.length];
    }
    return s.slice(0, len);
  };
  const addr = (seed) => 'terra1' + word('addr:' + seed, 38);

  const ago = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 5) return 'just now';
    if (s < 60) return s + ' s ago';
    const m = Math.floor(s / 60);
    if (m < 60) return m + ' m ago';
    const h = Math.floor(m / 60);
    if (h < 48) return h + ' h ' + (m % 60) + ' m ago';
    return Math.floor(h / 24) + ' d ' + (h % 24) + ' h ago';
  };
  const left = (ms) => {
    if (ms <= 0) return 'ended';
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return (d ? d + ' d ' : '') + (h ? h + ' h ' : '') + m + ' m';
  };
  const dur = (ms) => {
    const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return (d ? d + ' d ' : '') + (h ? h + ' h ' : '') + m + ' m';
  };
  const clock = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  // Authored line icons, one stroke and weight.
  const I = {
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    wallet: '<path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h8A1.5 1.5 0 0 1 13 5.5V6"/><path d="M2 5.5v6A1.5 1.5 0 0 0 3.5 13h9a1.5 1.5 0 0 0 1.5-1.5v-4A1.5 1.5 0 0 0 12.5 6H2"/><path d="M11 9.5h2.5"/>',
    sun: '<circle cx="8" cy="8" r="2.6"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/>',
    moon: '<path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z"/>',
    down: '<path d="M4 6l4 4 4-4"/>',
    left: '<path d="M10 3.5L5.5 8l4.5 4.5"/>',
    right: '<path d="M6 3.5L10.5 8 6 12.5"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5v-2A1.5 1.5 0 0 0 9 2H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 10h1.5"/>',
    check: '<path d="M3 8.5l3.2 3.2L13 5"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    out: '<path d="M6 3.5h6.5V10M12.5 3.5L3.5 12.5"/>',
    clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
    cube: '<path d="M8 1.8l5.5 3v6.4l-5.5 3-5.5-3V4.8z"/><path d="M2.5 4.8L8 7.8l5.5-3M8 7.8v6.4"/>',
    swap: '<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/>',
    users: '<circle cx="6" cy="5.5" r="2.4"/><path d="M1.8 13.2a4.2 4.2 0 0 1 8.4 0"/><path d="M10.4 3.6a2.4 2.4 0 0 1 0 4.6M11 9.4a4.2 4.2 0 0 1 3.2 3.8"/>',
    vote: '<path d="M5.5 2.5h5l1.5 5h-8z"/><path d="M2.5 7.5h11v5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M5.2 10.2l1.6 1.6 3.4-3.4"/>',
    sliders: '<path d="M2 4.5h12M2 8h12M2 11.5h12"/><circle cx="5.5" cy="4.5" r="1.5"/><circle cx="10.5" cy="8" r="1.5"/><circle cx="6.5" cy="11.5" r="1.5"/>',
    link: '<path d="M6.5 9.5l3-3"/><path d="M7.5 4.5l1.3-1.3a2.5 2.5 0 0 1 3.5 3.5L9 9.5"/><path d="M8.5 11.5l-1.3 1.3a2.5 2.5 0 0 1-3.5-3.5L5 8.5"/>',
    pulse: '<path d="M1.5 8.5h3l1.8-5 2.6 9 1.9-4h4.7"/>',
    layers: '<path d="M8 2l6 3-6 3-6-3z"/><path d="M2 8.5l6 3 6-3M2 11.5l6 3 6-3"/>',
    code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
    drop: '<path d="M8 1.8s4.5 4.6 4.5 7.7a4.5 4.5 0 0 1-9 0C3.5 6.4 8 1.8 8 1.8z"/>',
    alert: '<path d="M8 2.2l6 11H2z"/><path d="M8 6.5v3M8 11.4v.1"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.5v3.5M8 5.2v.1"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12"/>',
    power: '<path d="M8 2v6"/><path d="M4.6 4.2a5 5 0 1 0 6.8 0"/>',
    arrow: '<path d="M2.5 8h11M10 4.5L13.5 8 10 11.5"/>',
    book: '<path d="M3 3.2A1.2 1.2 0 0 1 4.2 2H13v10.5H4.2A1.2 1.2 0 0 0 3 13.7z"/><path d="M3 12.5a1.2 1.2 0 0 1 4.2-1.2H13"/>',
    branch: '<circle cx="4" cy="4" r="1.5"/><circle cx="4" cy="12" r="1.5"/><circle cx="12" cy="8" r="1.5"/><path d="M4 5.5v5M4 9.5a5 5 0 0 1 5-5h1.5"/>'
  };
  const icon = (name) => (name ? '<svg class="i" viewBox="0 0 16 16" aria-hidden="true">' + (I[name] || '') + '</svg>' : '');

  const led = (state, pulse) => '<span class="led led--' + state + (pulse ? ' is-pulse' : '') + '" aria-hidden="true"></span>';
  const status = (state, label) => '<span class="status status--' + state + '">' + led(state) + esc(label) + '</span>';
  const chip = (kind, label) => '<span class="chip' + (kind ? ' chip--' + kind : '') + '">' + esc(label) + '</span>';
  const copy = (text, label) => '<button type="button" class="copy" data-act="copy" data-copy="' + esc(text) + '" aria-label="' + esc(label || 'Copy') + '" title="' + esc(label || 'Copy') + '">' + icon('copy') + '</button>';
  const hashText = (text) => '<span class="hash"><span class="mono">' + esc(text) + '</span>' + copy(text, 'Copy hash') + '</span>';
  const monogram = (name) => {
    const initials = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
    return '<span class="mg" aria-hidden="true">' + esc(initials.toUpperCase()) + '</span>';
  };
  const who = (v, sub, href) => {
    const name = href ? '<a class="who-name" href="' + href + '">' + esc(v.moniker) + '</a>' : '<span class="who-name">' + esc(v.moniker) + '</span>';
    return '<span class="who">' + monogram(v.moniker) + '<span class="who-text">' + name + (sub ? '<span class="who-sub">' + sub + '</span>' : '') + '</span></span>';
  };
  const bar = (share) => '<span class="bar" aria-hidden="true"><i style="width:' + Math.max(1.5, share * 100).toFixed(2) + '%"></i></span>';
  const tally = (t) => '<span class="tally" role="img" aria-label="Yes ' + t.yes + '%, no ' + t.no + '%, abstain ' + t.abstain + '%, veto ' + t.veto + '%"><i class="y" style="width:' + t.yes + '%"></i><i class="n" style="width:' + t.no + '%"></i><i class="a" style="width:' + t.abstain + '%"></i><i class="v" style="width:' + t.veto + '%"></i></span>';

  const kv = (rows) => '<dl class="kv">' + rows.map((r) => '<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl>';
  const mini = (cells) => '<dl class="mini">' + cells.map((c) => '<div><dt>' + esc(c[0]) + '</dt><dd>' + c[1] + '</dd></div>').join('') + '</dl>';
  const readout = (cells, frag) => '<dl class="readout"' + (frag ? ' data-frag="readout"' : '') + '>' + cells.map((c) => '<div><dt>' + esc(c[0]) + '</dt><dd' + (c[2] === 'lead' ? ' class="lead"' : '') + '>' + c[1] + '</dd></div>').join('') + '</dl>';

  function btn(label, o) {
    o = o || {};
    const cls = 'btn' + (o.cls ? ' ' + o.cls : '');
    let attrs = ' class="' + cls + '"' + (o.id ? ' id="' + o.id + '"' : '') + (o.title ? ' title="' + esc(o.title) + '"' : '') + (o.iconOnly ? ' aria-label="' + esc(label) + '"' : '');
    const inner = icon(o.icon) + (o.iconOnly ? '' : esc(label));
    if (o.href) {
      return '<a' + attrs + ' href="' + o.href + '"' + (o.blank ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + inner + '</a>';
    }
    attrs += ' type="button"' + (o.act ? ' data-act="' + o.act + '"' : '') + (o.data ? ' ' + o.data : '') + (o.disabled ? ' disabled' : '') + (o.expanded ? ' aria-expanded="true"' : '');
    return '<button' + attrs + '>' + inner + '</button>';
  }

  function panel(o) {
    return '<section class="panel' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + '>'
      + '<header class="panel-h"><h2>' + icon(o.icon) + esc(o.title) + '</h2>' + (o.meta ? '<div class="meta">' + o.meta + '</div>' : '') + '</header>'
      + (o.body ? '<div class="panel-b' + (o.flush ? ' panel-b--flush' : '') + '">' + o.body + '</div>' : '')
      + (o.foot ? '<footer class="panel-f">' + o.foot + '</footer>' : '')
      + '</section>';
  }

  function empty(o) {
    return '<div class="empty">' + icon(o.icon || 'info') + '<p class="empty-title">' + esc(o.title) + '</p><p>' + o.text + '</p>' + (o.action || '') + '</div>';
  }

  // The signature orbit: the join site's orbit, drawn from the latest block.
  // One node per validator, sized by voting power. Filled nodes signed, ember proposes.
  function orbit(b) {
    const vs = D.validators, W = 420, H = 256, cx = 210, cy = 128, t = -0.2, c = Math.cos(t), s = Math.sin(t);
    const f = (v) => v.toFixed(1);
    let g = '<defs><pattern id="orb-dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="var(--orb-dot)"/></pattern></defs>'
      + '<rect x="14" y="16" width="392" height="224" fill="url(#orb-dots)"/>'
      + '<g transform="rotate(' + (t * 180 / Math.PI).toFixed(2) + ' ' + cx + ' ' + cy + ')">'
      + '<ellipse class="orb-r1" cx="' + cx + '" cy="' + cy + '" rx="189" ry="94" stroke-dasharray="2 6"/>'
      + '<ellipse class="orb-r2" cx="' + cx + '" cy="' + cy + '" rx="157" ry="78"/>'
      + '<ellipse class="orb-r3" cx="' + cx + '" cy="' + cy + '" rx="114" ry="56"/>'
      + '<ellipse class="orb-r4" cx="' + cx + '" cy="' + cy + '" rx="81" ry="41" stroke-dasharray="2 6"/>'
      + '<ellipse class="orb-r5" cx="' + cx + '" cy="' + cy + '" rx="14" ry="14"/></g>';
    const nodes = vs.map((v, i) => {
      const a = (i * Math.PI * 2) / vs.length - 0.75, ex = 157 * Math.cos(a), ey = 78 * Math.sin(a);
      return { v: v, x: cx + ex * c - ey * s, y: cy + ex * s + ey * c, r: 6 + ((v.share - 0.09) / 0.11) * 6 };
    });
    const hit = (p, q) => p.l < q.r && p.r > q.l && p.t < q.b && p.b > q.t;
    const nodeBoxes = nodes.map((o) => ({ l: o.x - o.r - 3, t: o.y - o.r - 3, r: o.x + o.r + 3, b: o.y + o.r + 3 }));
    const taken = [];
    nodes.forEach((o, i) => {
      const v = o.v, x = o.x, y = o.y, r = o.r, dx = x - cx, dy = y - cy, w = v.short.length * 6.7;
      const isP = v.rank === b.proposer, ok = v.rank !== b.missRank;
      const state = isP ? 'proposed this block' : ok ? 'signed' : 'did not sign';
      g += '<line class="orb-line' + (isP ? ' is-p' : '') + '" x1="' + f(x) + '" y1="' + f(y) + '" x2="' + cx + '" y2="' + cy + '"/>'
        + '<circle class="orb-node' + (isP ? ' is-p' : ok ? ' is-ok' : ' is-miss') + '" cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '"><title>' + esc(v.moniker + ' · ' + pct(v.share * 100) + ' of voting power · ' + state) + '</title></circle>'
        + '<circle class="orb-core" cx="' + f(x) + '" cy="' + f(y) + '" r="2.4"/>';
      /* A label sits beside its node, or above or below it, whichever is clear of the frame, every node and the labels placed before it. */
      const side = dx >= 0 ? 1 : -1, up = dy < 0;
      const horiz = [side > 0 ? 'start' : 'end', x + side * (r + 7), y + 4];
      const vert = ['middle', x, y + (up ? -(r + 8) : r + 15)];
      const cands = Math.abs(dx) < 40 ? [vert, horiz] : [horiz, vert];
      cands.push(['middle', x, y + (up ? r + 15 : -(r + 8))], [side > 0 ? 'end' : 'start', x - side * (r + 7), y + 4]);
      let pick = cands[0];
      for (const cd of cands) {
        const l = cd[0] === 'start' ? cd[1] - 6 : cd[0] === 'end' ? cd[1] - w - 6 : cd[1] - w / 2 - 6;
        const rect = { l: l, t: cd[2] - 10, r: l + w + 12, b: cd[2] + 4 };
        if (rect.l < 8 || rect.r > W - 8 || rect.t < 8 || rect.b > H - 4 || taken.some((q) => hit(rect, q)) || nodeBoxes.some((q, j) => j !== i && hit(rect, q))) continue;
        pick = cd; taken.push(rect); break;
      }
      g += '<text class="orb-label" x="' + f(pick[1]) + '" y="' + f(pick[2]) + '" text-anchor="' + pick[0] + '">' + esc(v.short) + '</text>';
    });
    g += '<circle class="orb-r5" cx="' + cx + '" cy="' + cy + '" r="13"/><circle class="orb-center" cx="' + cx + '" cy="' + cy + '" r="5"/>';
    const p = vs[b.proposer - 1];
    return '<svg class="orbit" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Signatures on block ' + n(b.height) + ': ' + b.signatures + ' of ' + vs.length + '. Proposer ' + esc(p.moniker) + '.">' + g + '</svg>';
  }

  // The lineage chart: a shared height axis from the Phoenix fork, one track per lane.
  function lineage(heads) {
    const a = D.laneById.v1, b = D.laneById.v2, h1 = heads.v1, h2 = heads.v2;
    const W = 780, H = 218, x0 = 16, x1 = W - 150, y = [58, 118, 178];
    const min = D.FORK - 260, max = h1 + 520;
    const X = (h) => x0 + ((h - min) / (max - min)) * (x1 - x0);
    const dy = y[1] - y[0];
    let g = '';
    [24075000, 24080000, 24085000, 24090000].forEach((tk) => {
      const x = X(tk).toFixed(1);
      const near = X(tk) < 44;
      g += '<line class="lin-grid" x1="' + x + '" y1="30" x2="' + x + '" y2="190"/><text class="lin-tick" x="' + (near ? '0' : x) + '" y="18" text-anchor="' + (near ? 'start' : 'middle') + '">' + n(tk) + '</text>';
    });
    const fx = X(D.FORK + 1).toFixed(1), px = X(b.fork).toFixed(1), hx1 = X(h1), hx2 = X(h2);
    g += '<line class="lin-fork" x1="' + fx + '" y1="30" x2="' + fx + '" y2="190"/><text class="lin-forklabel" x="' + fx + '" y="208">Phoenix fork</text>';
    g += '<line class="lin-track" x1="' + fx + '" y1="' + y[0] + '" x2="' + hx1.toFixed(1) + '" y2="' + y[0] + '"/>';
    g += '<path class="lin-track" d="M' + fx + ' ' + y[0] + 'H' + px + 'c10 0 10 ' + dy + ' 22 ' + dy + 'H' + hx2.toFixed(1) + '"/>';
    g += '<circle cx="' + fx + '" cy="' + y[0] + '" r="4" fill="var(--ember)"/>';
    g += '<circle cx="' + px + '" cy="' + y[0] + '" r="4" fill="var(--panel)" stroke="var(--live)" stroke-width="2"><title>Pledge v2 leaves this line at height ' + n(b.fork) + '</title></circle>';
    const sx = hx2 - 14, ex = hx2 + 36;
    g += '<path class="lin-pending" d="M' + sx.toFixed(1) + ' ' + y[1] + 'c10 0 10 ' + dy + ' 22 ' + dy + 'h12"/>';
    g += '<circle class="lin-hollow" cx="' + ex.toFixed(1) + '" cy="' + y[2] + '" r="5"/>'
      + '<text class="lin-lane" x="' + (ex + 12).toFixed(1) + '" y="' + (y[2] + 4) + '">Pledge v3</text>'
      + '<text class="lin-h" x="' + (ex + 12).toFixed(1) + '" y="' + (y[2] + 19) + '">launch pending</text>';
    const head = (x, yy, lane, h) => '<circle class="lin-halo" cx="' + x.toFixed(1) + '" cy="' + yy + '" r="10"/><circle class="lin-head" cx="' + x.toFixed(1) + '" cy="' + yy + '" r="5"/>'
      + '<text class="lin-lane" x="' + (x + 16).toFixed(1) + '" y="' + (yy - 1) + '">' + esc(lane.name) + '</text>'
      + '<text class="lin-h" x="' + (x + 16).toFixed(1) + '" y="' + (yy + 14) + '" data-live="head:' + lane.id + '">' + n(h) + '</text>';
    g += head(hx1, y[0], a, h1) + head(hx2, y[1], b, h2);
    const my = (y[0] + y[1]) / 2, d = h1 - h2;
    g += '<path class="lin-drift" d="M' + hx2.toFixed(1) + ' ' + (my - 5) + 'v5H' + hx1.toFixed(1) + 'v-5"/>'
      + '<text class="lin-driftlabel" x="' + ((hx2 + hx1) / 2).toFixed(1) + '" y="' + (my - 8) + '" text-anchor="middle">Pledge v2 trails Pledge v1 by ' + n(d) + ' blocks, about ' + dur(d * 5300) + '</text>';
    return '<svg class="lineage" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Lineage chart. Pledge v1 and v2 fork from Phoenix state at height 24,074,916. Pledge v2 leaves the v1 line at height 24,076,318 and trails v1 by ' + n(d) + ' blocks. Pledge v3 has not launched.">' + g + '</svg>';
  }

  function spark(values) {
    const W = 600, H = 56, gap = 2, bw = (W - gap * (values.length - 1)) / values.length;
    const rects = values.map((v, i) => {
      const h = v ? Math.max(5, Math.min(1, v / 3) * (H - 6)) : 1.5;
      return '<rect x="' + (i * (bw + gap)).toFixed(1) + '" y="' + (H - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1" opacity="' + (v ? 1 : .3) + '"/>';
    }).join('');
    return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Transactions in the last ' + values.length + ' blocks">' + rects + '</svg>';
  }

  // Signed-block window: one bar per block, hollow red where a block was missed.
  function ubars(rank) {
    const missed = D.validators[rank - 1].missed, set = {};
    for (let j = 0; j < missed; j++) set[(j * 41 + rank * 17) % 100] = 1;
    let s = '<span class="ubars" role="img" aria-label="Signed ' + (100 - missed) + ' of the last 100 blocks">';
    for (let i = 0; i < 100; i++) s += '<i' + (set[i] ? ' class="is-miss"' : '') + '></i>';
    return s + '</span>';
  }

  PX.ui = { esc, n, pct, f1, host, hex64, addr, ago, left, dur, clock, icon, led, status, chip, copy, hashText, monogram, who, bar, tally, kv, readout, mini, btn, panel, empty, orbit, lineage, spark, ubars };
})();
