// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, the filters, a per-protocol
// detail drawer with the model's own arithmetic and the protocol's farm plan,
// the peer table and the live-token comparison. No network: every byte it
// shows comes from that one data file.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var rowsEl = document.getElementById('rows');
  var countEl = document.getElementById('count');
  var emptyEl = document.getElementById('empty');
  if (!DATA || !rowsEl) {
    if (countEl) countEl.textContent = 'No radar data was loaded. The data file sits beside this dashboard.';
    return;
  }

  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    mintvl: Number(params.get('mintvl') || 0) || 0,
    sort: params.get('sort') || 'implied',
    watchlist: params.get('watchlist') === '1',
    selected: null
  };

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (k === 'text') n.textContent = attrs[k];
        else if (k === 'html') n.innerHTML = attrs[k];
        else if (k === 'class') n.className = attrs[k];
        else n.setAttribute(k, attrs[k]);
      }
    }
    (children || []).forEach(function (c) { if (c !== null && c !== undefined) n.appendChild(c); });
    return n;
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtInt(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '\u00d7' + n.toFixed(2);
  }

  // ---- header stats -------------------------------------------------------
  var totalImplied = DATA.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  var watchCount = DATA.rows.filter(function (r) { return r.watchlist; }).length;
  document.getElementById('asof').textContent = DATA.as_of;
  var stats = document.getElementById('stats');
  [
    ['Protocols ranked', String(DATA.board_size), watchCount + ' on the watchlist'],
    ['Total implied value', fmtUsd(totalImplied), 'across the whole board'],
    ['Top implied value', fmtUsd(DATA.rows[0] ? DATA.rows[0].implied_value_usd : 0), DATA.rows[0] ? DATA.rows[0].name : ''],
    ['Watchlist floor', fmtUsd(DATA.floor_usd), 'TVL to make the watchlist']
  ].forEach(function (s) {
    var d = el('div', {}, [el('dt', { text: s[0] }), el('dd', {}, [document.createTextNode(s[1]), el('small', { text: s[2] })])]);
    stats.appendChild(d);
  });

  // ---- filter controls ----------------------------------------------------
  var qInput = document.getElementById('q');
  var catSel = document.getElementById('category');
  var chainSel = document.getElementById('chain');
  var minTvlSel = document.getElementById('mintvl');
  var sortSel = document.getElementById('sort');
  var wlBox = document.getElementById('watchlist');

  var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
  catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
  cats.forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
  var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains); }, []))).sort();
  chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
  chains.forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });

  qInput.value = state.q;
  catSel.value = cats.indexOf(state.category) >= 0 ? state.category : 'all';
  chainSel.value = chains.indexOf(state.chain) >= 0 ? state.chain : 'all';
  minTvlSel.value = String([0, 50000000, 100000000, 500000000].indexOf(state.mintvl) >= 0 ? state.mintvl : 0);
  sortSel.value = ['implied', 'tvl', 'growth', 'age', 'name'].indexOf(state.sort) >= 0 ? state.sort : 'implied';
  wlBox.checked = state.watchlist;
  state.category = catSel.value;
  state.chain = chainSel.value;
  state.mintvl = Number(minTvlSel.value);
  state.sort = sortSel.value;

  function syncUrl() {
    try {
      var p = new URLSearchParams();
      if (state.q) p.set('q', state.q);
      if (state.category !== 'all') p.set('category', state.category);
      if (state.chain !== 'all') p.set('chain', state.chain);
      if (state.mintvl) p.set('mintvl', String(state.mintvl));
      if (state.sort !== 'implied') p.set('sort', state.sort);
      if (state.watchlist) p.set('watchlist', '1');
      var qs = p.toString();
      history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    } catch (e) { /* file URLs may refuse history edits; the page still works */ }
  }

  // ---- board --------------------------------------------------------------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlist && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.mintvl) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function sorted(list) {
    var k = state.sort;
    return list.slice().sort(function (a, b) {
      if (k === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (k === 'growth') return (b.change_7d === null ? -Infinity : b.change_7d) - (a.change_7d === null ? -Infinity : a.change_7d);
      if (k === 'age') return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days);
      if (k === 'name') return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      return a.rank - b.rank;
    });
  }

  function render() {
    var list = sorted(filtered());
    rowsEl.textContent = '';
    list.forEach(function (r) {
      var tr = el('tr', { tabindex: '0', 'data-slug': r.slug });
      if (state.selected === r.slug) tr.className = 'sel';
      var growth = el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) });
      var nameCell = el('td', {}, [
        el('span', { class: 'name', text: r.name }),
        r.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null,
        el('div', { class: 'slug', text: r.slug })
      ]);
      tr.appendChild(el('td', { class: 'num', text: '#' + r.rank }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r.category || 'Other' }));
      tr.appendChild(el('td', { text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(growth);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
      tr.appendChild(el('td', { class: 'num', text: fmtMult(r.peer_multiple) }));
      tr.appendChild(el('td', { class: 'num implied', text: fmtUsd(r.implied_value_usd) }));
      tr.addEventListener('click', function () { openDetail(r.slug); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); }
      });
      rowsEl.appendChild(tr);
    });
    emptyEl.hidden = list.length > 0;
    countEl.textContent = 'Showing ' + list.length + ' of ' + DATA.board_size + ' protocols' +
      (state.watchlist ? ' (watchlist only)' : '') + ' \u00b7 ' + watchCount + ' watchlist protocols covered in full';
    syncUrl();
  }

  // ---- detail drawer ------------------------------------------------------
  var drawer = document.getElementById('drawer');
  var detailEl = document.getElementById('detail');

  function peerLiveCount(category) {
    var found = null;
    DATA.peers.forEach(function (p) { if (p.category === category) found = p; });
    return found ? found.live_count : 0;
  }

  function openDetail(slug) {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.selected = slug;
    detailEl.textContent = '';
    detailEl.appendChild(el('p', { class: 'eyebrow', text: 'RANK #' + r.rank + (r.watchlist ? ' \u00b7 WATCHLIST' : '') }));
    detailEl.appendChild(el('h2', { text: r.name }));
    detailEl.appendChild(el('p', { class: 'slug', text: r.slug + ' \u00b7 ' + (r.category || 'Other') }));

    var facts = el('dl', { class: 'facts' });
    [
      ['TVL', fmtUsd(r.tvl_usd)],
      ['7-day change', fmtPct(r.change_7d)],
      ['Implied value', fmtUsd(r.implied_value_usd)],
      ['Age', fmtAge(r.age_days)],
      ['Chains', r.chains.join(', ') || 'n/a'],
      ['Listed', r.listed_at || 'unknown']
    ].forEach(function (f) {
      facts.appendChild(el('div', {}, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]));
    });
    detailEl.appendChild(facts);

    detailEl.appendChild(el('h3', { text: 'How the value is built' }));
    var bd = el('table', { class: 'breakdown' });
    var body = el('tbody');
    [
      ['TVL', fmtInt(r.tvl_usd)],
      ['\u00d7 Peer multiple (' + peerLiveCount(r.category || 'Other') + ' live peers in ' + (r.category || 'Other') + ')', fmtMult(r.peer_multiple)],
      ['\u00d7 Growth', fmtMult(r.growth_multiplier)],
      ['\u00d7 Maturity', fmtMult(r.maturity_multiplier)],
      ['\u00d7 Chains', fmtMult(r.chain_multiplier)],
      ['= Implied value', fmtInt(r.implied_value_usd)]
    ].forEach(function (row) {
      body.appendChild(el('tr', {}, [el('td', { text: row[0] }), el('td', { class: 'num', text: row[1] })]));
    });
    bd.appendChild(body);
    detailEl.appendChild(bd);
    detailEl.appendChild(el('p', { class: 'fine', text: 'Rounded to whole dollars; the product of the rounded factors can differ by a dollar or two.' }));

    detailEl.appendChild(el('h3', { text: 'Farm plan — what to do' }));
    var ol = el('ol');
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    detailEl.appendChild(ol);
    detailEl.appendChild(el('p', {
      class: 'fine',
      text: 'This protocol records no token in the snapshot, and this plan farms the protocol as it stands: it does not promise a token, an airdrop or any payout. Never pay anyone to claim for you.'
    }));

    drawer.hidden = false;
    try { history.replaceState(null, '', window.location.pathname + window.location.search + '#p=' + slug); } catch (e) { /* keep the drawer anyway */ }
    render();
  }

  function closeDetail() {
    state.selected = null;
    drawer.hidden = true;
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
    render();
  }

  document.getElementById('drawer-close').addEventListener('click', closeDetail);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !drawer.hidden) closeDetail(); });

  // ---- peer table + live table --------------------------------------------
  var peerRows = document.getElementById('peerrows');
  DATA.peers.forEach(function (p) {
    peerRows.appendChild(el('tr', {}, [
      el('td', { text: p.category }),
      el('td', { class: 'num', text: String(p.live_count) }),
      el('td', { class: 'num', text: p.median_multiple === null ? 'n/a' : fmtMult(p.median_multiple) }),
      el('td', { class: 'num', text: fmtMult(p.multiple_used) })
    ]));
  });
  var liveRows = document.getElementById('liverows');
  DATA.live.forEach(function (p) {
    liveRows.appendChild(el('tr', {}, [
      el('td', {}, [el('span', { class: 'name', text: p.name }), el('div', { class: 'slug', text: p.slug })]),
      el('td', { text: p.category || 'Other' }),
      el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }),
      el('td', { class: 'num', text: fmtUsd(p.mcap_usd) }),
      el('td', { class: 'num', text: fmtMult(p.mcap_usd / p.tvl_usd) })
    ]));
  });

  // ---- wire the controls ---------------------------------------------------
  qInput.addEventListener('input', function () { state.q = qInput.value; render(); });
  catSel.addEventListener('change', function () { state.category = catSel.value; render(); });
  chainSel.addEventListener('change', function () { state.chain = chainSel.value; render(); });
  minTvlSel.addEventListener('change', function () { state.mintvl = Number(minTvlSel.value); render(); });
  sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
  wlBox.addEventListener('change', function () { state.watchlist = wlBox.checked; render(); });
  document.getElementById('reset').addEventListener('click', function () {
    state.q = ''; state.category = 'all'; state.chain = 'all'; state.mintvl = 0; state.sort = 'implied'; state.watchlist = false;
    qInput.value = ''; catSel.value = 'all'; chainSel.value = 'all'; minTvlSel.value = '0'; sortSel.value = 'implied'; wlBox.checked = false;
    render();
  });

  render();
  var hash = window.location.hash.match(/#p=([A-Za-z0-9._-]+)/);
  if (hash) openDetail(hash[1]);
})();
