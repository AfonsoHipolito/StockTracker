// Phone app screens: Portfolio (Assets/Positions) and Analysis (list and detail).
// State changes are animated: the chart, groups, tabs, lists and screens.
(function () {
    'use strict';
    const C = window.Calc;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const signCls = v => (Math.round(v * 100) >= 0 ? 'up' : 'down');
    const arrow = v => (Math.round(v * 100) >= 0 ? '▲' : '▼');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const DURATION = reduceMotion ? 0 : 500;

    const state = {
        SQL: null, bytes: null, loaded: false,
        positions: [], groups: [], stocks: [], dataDate: null,
        tab: 'ativos', sortKey: 'total', typeFilter: null, openTypes: new Set(),
        stockFilter: 'all', query: '', dataOpen: false,
    };

    // Volta a disparar uma animação CSS (classe com @keyframes).
    function replay(el, cls) {
        if (!el || reduceMotion) return;
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
    }

    // ── Dados ───────────────────────────────────────────────────────────────
    function setData(data, bytes, { keepView = false } = {}) {
        const now = new Date();
        state.bytes = bytes;
        state.positions = data.positions.map(p => C.computePosition(p, now));
        state.groups = C.groupByType(state.positions);
        state.stocks = data.stocks;
        state.dataDate = data.dataDate;
        if (!keepView) {
            state.openTypes = new Set();
            state.typeFilter = null;
            state.stockFilter = state.stocks.some(s => s.interested) ? 'fav' : 'all';
        }
        state.loaded = true;
    }

    async function openFile(file) {
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const data = window.StockData.readDatabase(state.SQL, bytes);
            await window.Storage.save(bytes);
            try { localStorage.removeItem(PRICES_KEY); } catch (err) { /* sem armazenamento */ }
            setData(data, bytes);
            location.hash = '#carteira';
            route(true);
        } catch (e) {
            toast(e && e.message ? e.message : 'Could not open the file.', 'error');
        }
    }

    // Alteração na Análise: grava a cópia do telemóvel e volta a ler.
    async function changeStocks(fn, message) {
        try {
            const bytes = fn(state.SQL, state.bytes);
            await window.Storage.save(bytes);
            setData(window.StockData.readDatabase(state.SQL, bytes), bytes, { keepView: true });
            if (message) toast(message, 'ok');
            return true;
        } catch (e) {
            toast('Could not save the change: ' + (e && e.message ? e.message : e), 'error');
            return false;
        }
    }

    function toast(msg, kind = 'error') {
        const t = $('toast');
        t.textContent = msg;
        t.className = 'toast toast-' + kind;
        t.hidden = false;
        replay(t, 'pop-in');
        clearTimeout(toast.timer);
        toast.timer = setTimeout(() => { t.hidden = true; }, kind === 'ok' ? 2500 : 5000);
    }

    // ── Prices (Yahoo Finance through the Android app) ───────────────────────
    const pendingNet = {};
    let netSeq = 0;
    window.__netDone = (id, ok, body) => {
        const p = pendingNet[id];
        if (!p) return;
        delete pendingNet[id];
        if (ok) p.resolve(body); else p.reject(new Error(body || 'Network error'));
    };
    function nativeFetch(url) {
        return new Promise((resolve, reject) => {
            const id = ++netSeq;
            pendingNet[id] = { resolve, reject };
            window.AndroidNet.get(id, url);
            setTimeout(() => { if (pendingNet[id]) { delete pendingNet[id]; reject(new Error('Timed out')); } }, 20000);
        });
    }

    const PRICES_KEY = 'stocktracker.pricesUpdatedAt';
    const pricesUpdatedAt = () => { try { return Number(localStorage.getItem(PRICES_KEY)) || 0; } catch (e) { return 0; } };

    let refreshing = false;
    async function refreshPrices() {
        if (refreshing) return;
        if (!window.AndroidNet) { toast('Price updates only work in the Android app.', 'error'); return; }
        refreshing = true;
        const btn = $('refresh-btn');
        btn.classList.add('spinning');
        btn.setAttribute('aria-busy', 'true');
        $('data-date').textContent = 'Updating…';
        try {
            const res = await window.Prices.refreshPrices(state.positions, nativeFetch);
            const n = Object.keys(res.prices).length;
            if (!n) throw new Error(Object.values(res.errors)[0] || 'No prices returned');
            const bytes = window.StockData.updatePrices(state.SQL, state.bytes, res.prices);
            await window.Storage.save(bytes);
            setData(window.StockData.readDatabase(state.SQL, bytes), bytes, { keepView: true });
            try { localStorage.setItem(PRICES_KEY, String(Date.now())); } catch (e) { /* sem armazenamento */ }
            renderCarteira();
            const failed = res.total - n;
            toast(`Prices updated · ${n} of ${res.total}${failed ? ` · ${failed} failed` : ''}`, failed ? 'warn' : 'ok');
        } catch (e) {
            renderDataLabel();
            toast('Could not update prices: ' + (e && e.message ? e.message : e) + '. Check your internet connection.', 'error');
        } finally {
            refreshing = false;
            btn.classList.remove('spinning');
            btn.removeAttribute('aria-busy');
        }
    }

    function renderDataLabel() {
        const at = pricesUpdatedAt();
        let text;
        if (at) {
            const d = new Date(at), now = new Date();
            const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
            text = d.toDateString() === now.toDateString() ? `Prices ${time}` : `Prices ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
        } else {
            const d = fmtDate(state.dataDate);
            text = d ? `Data from ${d}` : 'Update prices';
        }
        $('data-date').textContent = text;
    }

    function openPicker() { $('db-file').value = ''; $('db-file').click(); }

    // ── Folha de ações (em baixo) ────────────────────────────────────────────
    function openSheet({ title, text, actions }) {
        const sheet = $('sheet');
        $('sheet-title').textContent = title || '';
        $('sheet-text').textContent = text || '';
        $('sheet-text').hidden = !text;
        $('sheet-actions').innerHTML = actions.map((a, i) =>
            `<button type="button" class="sheet-btn ${a.danger ? 'danger' : ''}" data-sheet="${i}">${esc(a.label)}</button>`).join('') +
            '<button type="button" class="sheet-btn cancel" data-sheet="cancel">Cancel</button>';
        sheet.hidden = false;
        sheet._actions = actions;
        requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('open')));
    }
    function closeSheet() {
        const sheet = $('sheet');
        if (sheet.hidden) return;
        sheet.classList.remove('open');
        setTimeout(() => { if (!sheet.classList.contains('open')) sheet.hidden = true; }, reduceMotion ? 0 : 250);
    }

    // ── Gráfico circular animado ────────────────────────────────────────────
    const R = 88, CIRC = 2 * Math.PI * R;
    const arcs = new Map(); // chave → <circle>
    let centerValues = { total: 0, pnl: 0, pnlPct: 0 };

    function updateDonut(view) {
        const g = $('donut-arcs');
        const gap = view.slices.length > 1 ? 2 : 0;
        const seen = new Set();
        let offset = 0;
        view.slices.forEach(s => {
            const key = (s.type || '') + '|' + s.label;
            seen.add(key);
            const len = Math.max(s.pct / 100 * CIRC - gap, 0.5);
            let el = arcs.get(key);
            if (!el) {
                el = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                el.setAttribute('cx', '112'); el.setAttribute('cy', '112'); el.setAttribute('r', String(R));
                el.setAttribute('class', 'arc');
                el.style.strokeDasharray = `0 ${CIRC}`;
                el.style.strokeDashoffset = String(-offset);
                el.style.stroke = s.color;
                g.appendChild(el);
                arcs.set(key, el);
                void el.getBoundingClientRect(); // fixa o estado inicial para a transição correr
            }
            el.style.stroke = s.color;
            el.style.strokeDasharray = `${len.toFixed(2)} ${(CIRC - len).toFixed(2)}`;
            el.style.strokeDashoffset = String(-offset);
            offset += s.pct / 100 * CIRC;
        });
        arcs.forEach((el, key) => {
            if (seen.has(key)) return;
            arcs.delete(key);
            el.style.strokeDasharray = `0 ${CIRC}`;
            setTimeout(() => el.remove(), DURATION);
        });

        $('donut').setAttribute('aria-label', 'Allocation: ' + view.slices.map(s => `${s.label} ${C.fmtNum(s.pct, 1)}%`).join(', '));
        const label = $('donut-label');
        if (label.textContent !== view.title) { label.textContent = view.title; replay(label, 'fade-in'); }
        animateCenter(view.sum);

        const legend = $('legend');
        legend.innerHTML = view.slices.map(s => `<span><span class="dot" style="background:${s.color}"></span>${esc(s.label)} ${C.fmtNum(s.pct, 1)}%</span>`).join('');
        replay(legend, 'fade-in');
    }

    function animateCenter(sum) {
        const from = Object.assign({}, centerValues), to = { total: sum.total, pnl: sum.pnl, pnlPct: sum.pnlPct };
        centerValues = to;
        const paint = v => {
            $('donut-value').textContent = C.fmtEur(v.total);
            const pnl = $('donut-pnl');
            pnl.className = 'pnl ' + signCls(to.pnl);
            pnl.textContent = `${arrow(to.pnl)} ${C.fmtEurSigned(v.pnl)} · ${C.fmtPctSigned(v.pnlPct)}`;
        };
        cancelAnimationFrame(animateCenter.raf);
        if (!DURATION) { paint(to); return; }
        const t0 = performance.now();
        const step = now => {
            const k = Math.min((now - t0) / DURATION, 1), e = 1 - Math.pow(1 - k, 3);
            paint({ total: from.total + (to.total - from.total) * e, pnl: from.pnl + (to.pnl - from.pnl) * e, pnlPct: from.pnlPct + (to.pnlPct - from.pnlPct) * e });
            if (k < 1) animateCenter.raf = requestAnimationFrame(step);
        };
        animateCenter.raf = requestAnimationFrame(step);
    }

    function updateChart() {
        updateDonut(C.chartView(state.groups, { tab: state.tab, openTypes: [...state.openTypes], typeFilter: state.typeFilter }));
    }

    // ── Carteira ────────────────────────────────────────────────────────────
    function fmtDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
        return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
    }

    function rowHtml(p) {
        const t = C.TYPES[p.type] || { badgeBg: '#1a1a1a', badgeFg: '#ffffff' };
        const badge = `<span class="badge" style="background:${t.badgeBg};color:${t.badgeFg}">${esc((p.ticker || p.name).slice(0, 6))}</span>`;
        let sub, pnl;
        if (['realestate', 'bonds'].includes(p.type)) {
            const since = fmtDate(p.startDate);
            sub = [since ? `since ${since}` : null, Number.isFinite(p.annualReturn) ? `${C.fmtNum(p.annualReturn, 1)}% p.a.` : null, p.finalizado ? null : 'pending'].filter(Boolean).join(' · ');
            pnl = p.finalizado ? `<span class="p ${signCls(p.pnl)}">${arrow(p.pnl)} ${C.fmtEurSigned(p.pnl)} · ${C.fmtPctSigned(p.pnlPct)}</span>` : '<span class="p muted">—</span>';
        } else {
            sub = `×${C.fmtUnits(p.units)}${p.reinvest ? ' · ↺' : ''}`;
            pnl = `<span class="p ${signCls(p.pnl)}">${arrow(p.pnl)} ${C.fmtEurSigned(p.pnl)} · ${C.fmtPctSigned(p.pnlPct)}</span>`;
        }
        return `<div class="row">${badge}<span class="info"><span class="nm">${esc(p.name)}</span><span class="sub">${esc(sub)}</span></span>
            <span class="val"><span class="v">${C.fmtEur(p.total)}</span>${pnl}</span></div>`;
    }

    function renderGroups() {
        $('panel-ativos').innerHTML = state.positions.length ? state.groups.map(g => {
            const open = state.openTypes.has(g.type);
            return `<div class="group${open ? ' open' : ''}" data-type-group="${g.type}">
                <button type="button" class="group-head" data-group="${g.type}" aria-expanded="${open}">
                    <span class="name"><span class="dot" style="background:${g.color}"></span>${esc(g.label)} <span class="count">· ${g.count}</span></span>
                    <span class="meta">${C.fmtEur(g.total)} <span class="pct ${signCls(g.pnl)}">${C.fmtPctSigned(g.pnlPct)}</span><span class="chev" aria-hidden="true">▾</span></span>
                </button>
                <div class="group-body"><div class="group-inner">${g.items.map(rowHtml).join('')}</div></div>
            </div>`;
        }).join('') : '<p class="empty">This database has no positions.</p>';
    }

    function renderPositions(animate) {
        const sum = C.summarize(state.positions);
        $('since-start').innerHTML = `Since start <span class="${signCls(sum.pnl)}">${C.fmtPctSigned(sum.pnlPct)}</span>`;
        $('sort-label').textContent = C.SORTS[state.sortKey].label;
        const chips = [{ type: null, label: `All · ${state.positions.length}` }].concat(state.groups.map(g => ({ type: g.type, label: g.label })));
        $('type-filters').innerHTML = chips.map(c => `<button type="button" class="chip" data-type="${c.type || ''}" aria-pressed="${state.typeFilter === c.type}">${esc(c.label)}</button>`).join('');
        const list = state.typeFilter ? state.positions.filter(p => p.type === state.typeFilter) : state.positions;
        $('positions-list').innerHTML = list.length ? C.sortPositions(list, state.sortKey).map(rowHtml).join('') : '<p class="empty">This database has no positions.</p>';
        if (animate) replay($('positions-list'), 'list-in');
    }

    function setTab(tab, animate) {
        state.tab = tab;
        $('segmented').dataset.active = tab;
        $('tab-ativos').setAttribute('aria-selected', String(tab === 'ativos'));
        $('tab-posicoes').setAttribute('aria-selected', String(tab === 'posicoes'));
        $('panel-ativos').hidden = tab !== 'ativos';
        $('panel-posicoes').hidden = tab !== 'posicoes';
        if (animate) replay(tab === 'ativos' ? $('panel-ativos') : $('panel-posicoes'), 'panel-in');
        updateChart();
    }

    function renderCarteira() {
        renderDataLabel();
        renderGroups();
        renderPositions(false);
        setTab(state.tab, false);
    }

    function toggleGroup(type) {
        const open = !state.openTypes.has(type);
        if (open) state.openTypes.add(type); else state.openTypes.delete(type);
        const el = document.querySelector(`[data-type-group="${type}"]`);
        if (el) {
            el.classList.toggle('open', open);
            el.querySelector('.group-head').setAttribute('aria-expanded', String(open));
        }
        updateChart();
    }

    // ── Análise ─────────────────────────────────────────────────────────────
    const SHORT = { good: 'Cheap', neutral: 'Fair', bad: 'Expensive' };
    const vcls = v => (v ? 'v-' + v : 'v-none');
    const ICON = {
        good: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3fe0b5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-label="Pass"><path d="M5 12l5 5 9-10"/></svg>',
        warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f7c24d" stroke-width="2.6" stroke-linecap="round" aria-label="Close"><path d="M12 6v8M12 18v.5"/></svg>',
        bad:  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff8080" stroke-width="2.6" stroke-linecap="round" aria-label="Fail"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        none: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5c5c5c" stroke-width="2.6" stroke-linecap="round" aria-label="No data"><path d="M6 12h12"/></svg>',
    };
    const STAR = filled => `<svg width="22" height="22" viewBox="0 0 24 24" fill="${filled ? '#f0a500' : 'none'}" stroke="${filled ? '#f0a500' : '#b3b3b3'}" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`;
    const TRASH = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#ff8080" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
    const REFRESH = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#b3b3b3" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>';
    const MORE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#8c8c8c" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

    function visibleStocks() {
        const q = state.query.trim().toLowerCase();
        return state.stocks
            .filter(s => state.stockFilter !== 'fav' || s.interested)
            .filter(s => !q || s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
            .sort((a, b) => (b.interested - a.interested) || a.ticker.localeCompare(b.ticker));
    }

    function renderAnalise(animate) {
        const favs = state.stocks.filter(s => s.interested).length;
        $('stock-filters').innerHTML =
            `<button type="button" class="chip" data-sf="fav" aria-pressed="${state.stockFilter === 'fav'}">★ Favourites · ${favs}</button>` +
            `<button type="button" class="chip" data-sf="all" aria-pressed="${state.stockFilter === 'all'}">All · ${state.stocks.length}</button>`;
        const list = visibleStocks();
        const card = s => {
            const score = C.healthScore(s);
            const scoreCls = score.total === 0 ? 'none' : score.good === score.total ? 'good' : score.good >= score.total - 1 ? 'warn' : 'bad';
            const metrics = C.ratios(s).filter(r => r.mini).map(r =>
                `<span class="metric"><span class="ml">${r.label}</span><span class="mv t-${r.verdict || 'none'}">${C.fmtValue(r.kind, r.value)}</span></span>`).join('');
            return `<div class="card" data-stock="${esc(s.id)}">
                <a class="card-link" href="#analise/${encodeURIComponent(s.id)}" aria-label="Open ${esc(s.ticker)}"></a>
                <span class="card-top">
                    <span class="avatar">${esc((s.ticker || '?').split('.')[0].slice(0, 4))}</span>
                    <span class="who"><span class="tk">${esc(s.ticker || '—')}</span><span class="cn">${esc(s.name)}</span></span>
                    <span class="right"><span class="pr">${Number.isFinite(s.price) ? C.fmtEur(s.price) : '—'}</span>
                        <span class="score v-${scoreCls}">${score.total ? `Health ${score.good}/${score.total}` : 'No health data'}</span></span>
                    <button type="button" class="icon-btn more" data-more="${esc(s.id)}" aria-label="Options for ${esc(s.ticker)}">${MORE}</button>
                </span>
                <span class="metrics">${metrics}</span>
            </div>`;
        };
        const section = (title, items) => items.length ? `<h2 class="list-title">${title}<span>${items.length}</span></h2>${items.map(card).join('')}` : '';
        let html;
        if (!list.length) html = `<p class="empty">${state.stocks.length ? (state.stockFilter === 'fav' && !state.query ? 'No favourites yet.' : 'No stocks match.') : 'This database has no analysed stocks.'}</p>`;
        else if (state.stockFilter === 'all') html = section('Favourites', list.filter(s => s.interested)) + section('Others', list.filter(s => !s.interested));
        else html = list.map(card).join('');
        $('stock-cards').innerHTML = html;
        if (animate) replay($('stock-cards'), 'list-in');
    }

    function stockActions(s, { fromDetail = false } = {}) {
        openSheet({
            title: `${s.ticker} · ${s.name}`,
            actions: [
                { label: s.interested ? 'Remove from favourites' : 'Add to favourites', run: () => toggleFavorite(s) },
                { label: 'Delete analysis', danger: true, run: () => confirmDelete(s, fromDetail) },
            ],
        });
    }

    async function toggleFavorite(s) {
        const fav = !s.interested;
        if (await changeStocks((SQL, b) => window.StockData.setFavorite(SQL, b, s.id, fav), fav ? `${s.ticker} added to favourites` : `${s.ticker} removed from favourites`)) route();
    }

    function confirmDelete(s, fromDetail) {
        setTimeout(() => openSheet({
            title: `Delete ${s.ticker}?`,
            text: 'The analysis and history of this stock are deleted from the copy on this phone. The computer app is not changed.',
            actions: [{ label: 'Delete', danger: true, run: async () => {
                if (await changeStocks((SQL, b) => window.StockData.deleteStock(SQL, b, s.id), `${s.ticker} deleted`)) {
                    if (fromDetail) location.hash = '#analise'; else route();
                }
            } }],
        }), reduceMotion ? 0 : 260);
    }

    // ── New analysis / refresh from Yahoo ──────────────────────────────────
    let searchSeq = 0, searchTimer = null, analysing = false;
    function renderNewResults(html) { $('new-results').innerHTML = html; }

    function searchStocks(q) {
        clearTimeout(searchTimer);
        q = q.trim();
        if (!q) { renderNewResults(''); return; }
        if (!window.AndroidNet) { renderNewResults('<p class="empty">Searching only works in the Android app.</p>'); return; }
        searchTimer = setTimeout(async () => {
            const mine = ++searchSeq;
            renderNewResults('<div class="busy"><span class="spinner"></span></div>');
            try {
                const results = window.Fundamentals.parseSearch(await nativeFetch(window.Fundamentals.searchUrl(q)));
                if (mine !== searchSeq) return;
                const have = new Set(state.stocks.map(s => s.ticker.toUpperCase()));
                renderNewResults(results.length ? results.map(r => `<button type="button" class="result" data-analyse="${esc(r.symbol)}">
                    <span class="avatar">${esc(r.symbol.split('.')[0].slice(0, 4))}</span>
                    <span class="who"><span class="tk">${esc(r.symbol)}</span><span class="cn">${esc(r.name)}</span>${have.has(r.symbol.toUpperCase()) ? '<span class="have">Already in your analyses</span>' : ''}</span>
                    <span class="ex">${esc(r.exchange)}</span></button>`).join('') : '<p class="empty">No stocks found.</p>');
                replay($('new-results'), 'list-in');
            } catch (e) {
                if (mine === searchSeq) renderNewResults(`<p class="empty">Search failed: ${esc(e.message || e)}. Check your internet connection.</p>`);
            }
        }, 350);
    }

    async function analyse(symbol, existingId) {
        if (analysing) return;
        if (!window.AndroidNet) { toast('This only works in the Android app.', 'error'); return; }
        const existing = existingId ? state.stocks.find(s => s.id === existingId) : state.stocks.find(s => s.ticker.toUpperCase() === symbol.toUpperCase());
        if (existing && !existingId) { location.hash = '#analise/' + encodeURIComponent(existing.id); toast(`${existing.ticker} is already in your analyses`, 'ok'); return; }
        analysing = true;
        const btn = $('refresh-stock');
        if (existingId && btn) btn.classList.add('spinning');
        else renderNewResults(`<div class="busy"><span class="spinner"></span>Analysing ${esc(symbol)}…</div>`);
        try {
            const stock = await window.Fundamentals.fetchFundamentals(symbol, nativeFetch);
            const saved = window.StockData.saveStock(state.SQL, state.bytes, stock, { id: existingId || null });
            await window.Storage.save(saved.bytes);
            setData(window.StockData.readDatabase(state.SQL, saved.bytes), saved.bytes, { keepView: true });
            const note = stock.source === 'statements' ? ' (from financial statements)' : '';
            toast(existingId ? `${stock.ticker} updated${note}` : `${stock.ticker} added${note}`, 'ok');
            if (existingId) route(); else { $('new-search').value = ''; renderNewResults(''); location.hash = '#analise/' + encodeURIComponent(saved.id); }
        } catch (e) {
            const msg = `Could not analyse ${symbol}: ${e && e.message ? e.message : e}`;
            if (existingId) toast(msg, 'error'); else renderNewResults(`<p class="empty">${esc(msg)}</p>`);
        } finally {
            analysing = false;
            if (btn) btn.classList.remove('spinning');
        }
    }

    function renderDetalhe(id) {
        const s = state.stocks.find(x => x.id === id);
        const el = $('view-detalhe');
        if (!s) { location.hash = '#analise'; return false; }
        const rs = C.ratios(s), hs = C.health(s), score = C.healthScore(s), g = C.growthUsed(s);
        const back = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
        const fmt2 = v => C.fmtValue('plain', v), pct = v => C.fmtValue('pct', v);
        el.innerHTML = `
        <header class="detail-head">
            <a class="icon-btn" href="#analise" aria-label="Back to list">${back}</a>
            <span class="title"><h1>${esc(s.ticker || '—')}</h1><span class="sub">${esc(s.name)}</span></span>
            <button type="button" class="icon-btn" id="refresh-stock" data-refresh="${esc(s.id)}" aria-label="Refresh data from Yahoo Finance">${REFRESH}</button>
            <button type="button" class="icon-btn star-btn" data-fav="${esc(s.id)}" aria-pressed="${s.interested}" aria-label="${s.interested ? 'Remove from favourites' : 'Add to favourites'}">${STAR(s.interested)}</button>
            <button type="button" class="icon-btn" data-delete="${esc(s.id)}" aria-label="Delete analysis">${TRASH}</button>
        </header>
        <div class="price-line"><span class="big">${Number.isFinite(s.price) ? C.fmtEur(s.price) : '—'}</span>${s.fxWarning ? `<span class="muted small">${esc(s.fxWarning)}</span>` : ''}</div>
        <div class="detail-body">
            <section>
                <h2 class="sec-title">VALUATION</h2>
                <div class="tiles">${rs.map((r, i) => `<div class="tile" style="--i:${i}"><span class="lb">${r.label}</span><span class="vl">${C.fmtValue(r.kind, r.value)}</span><span class="vd ${vcls(r.verdict)}">${r.verdict ? SHORT[r.verdict] : 'No data'}</span></div>`).join('')}</div>
            </section>
            <section class="box">
                <h2 class="sec-title" style="margin-bottom:4px">FINANCIAL HEALTH <span class="${score.total && score.good === score.total ? 'up' : ''}">${score.total ? `${score.good}/${score.total}` : '—'}</span></h2>
                ${hs.map(h => `<div class="check">${ICON[h.verdict || 'none']}<span class="lb">${h.label}</span>${h.kind === 'pills'
                    ? `<span class="pills">${h.pills.length ? h.pills.map(p => `<span class="${vcls(p.cls === 'neutral' ? null : p.cls)}">${p.year}</span>`).join('') : '<span class="v-none">—</span>'}</span>`
                    : `<span class="vl">${C.fmtValue(h.kind, h.value)}</span>`}</div>`).join('')}
            </section>
            <div class="collapsible${state.dataOpen ? ' open' : ''}" id="data-section">
                <button type="button" class="toggle" data-action="toggle-data" aria-expanded="${state.dataOpen}">Data and history <span class="chev" aria-hidden="true">▾</span></button>
                <div class="group-body"><div class="group-inner">
                <section class="box" style="margin-top:14px">
                    <dl class="kv">
                        <dt>EPS (ttm)</dt><dd>€${fmt2(s.eps)}</dd>
                        <dt>EPS next year</dt><dd>€${fmt2(s.epsNextY)}</dd>
                        <dt>Revenue per share</dt><dd>€${fmt2(s.salesPerShare)}</dd>
                        <dt>Dividend yield</dt><dd>${pct(s.dividendYield)}</dd>
                        <dt>Growth used (${g.source === 'manual' ? 'manual' : 'history'})</dt><dd>${C.fmtValue('growth', g.value)}</dd>
                        <dt>ROE</dt><dd>${pct(s.roe)}</dd>
                        <dt>Net margin</dt><dd>${pct(s.profitMargin)}</dd>
                        <dt>Gross margin</dt><dd>${pct(s.grossMargin)}</dd>
                    </dl>
                    ${s.history.length ? `<table class="hist"><thead><tr><th>Year</th><th>EPS</th><th>Rev./share</th><th>FCF/share</th></tr></thead><tbody>
                        ${s.history.slice().sort((a, b) => b.year - a.year).map(h => `<tr><td>${h.year}</td><td>${fmt2(h.eps)}</td><td>${fmt2(h.salesPerShare)}</td><td>${fmt2(h.freeCashFlowPerShare)}</td></tr>`).join('')}
                    </tbody></table>` : '<p class="muted small">No history. Refresh this stock on the computer.</p>'}
                    <p class="muted small" style="margin:0 0 10px">To edit the values, use the computer app.</p>
                </section>
                </div></div>
            </div>
        </div>`;
        return true;
    }

    // ── Navegação ───────────────────────────────────────────────────────────
    let currentView = null;
    function show(viewId, nav) {
        ['view-welcome', 'view-carteira', 'view-analise', 'view-detalhe', 'view-nova'].forEach(v => { $(v).hidden = v !== viewId; });
        $('bottom-nav').hidden = viewId === 'view-welcome';
        document.querySelectorAll('.bottom-nav a').forEach(a => {
            if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        });
        if (currentView !== viewId) replay($(viewId), viewId === 'view-detalhe' || viewId === 'view-nova' ? 'slide-in' : 'view-in');
        currentView = viewId;
    }

    function route(fresh) {
        closeSheet();
        if (!state.loaded) { show('view-welcome'); return; }
        const parts = location.hash.replace(/^#/, '').split('/');
        if (parts[0] === 'analise' && parts[1] === 'new') {
            show('view-nova', 'analise');
            setTimeout(() => $('new-search').focus(), 50);
        } else if (parts[0] === 'analise' && parts[1]) {
            const entering = currentView !== 'view-detalhe';
            if (entering) state.dataOpen = false;
            if (!renderDetalhe(decodeURIComponent(parts[1]))) return;
            show('view-detalhe', 'analise');
            if (entering) window.scrollTo(0, 0);
        } else if (parts[0] === 'analise') {
            renderAnalise(currentView !== 'view-analise');
            show('view-analise', 'analise');
        } else {
            if (fresh || currentView !== 'view-carteira') renderCarteira();
            show('view-carteira', 'carteira');
        }
    }

    // ── Eventos ─────────────────────────────────────────────────────────────
    document.addEventListener('click', e => {
        const t = e.target.closest('[data-action],[data-tab],[data-group],[data-type],[data-sf],[data-more],[data-fav],[data-delete],[data-sheet],[data-analyse],[data-refresh],#sort-btn,#sheet');
        if (!t) return;
        if (t.id === 'sheet') { if (e.target === t) closeSheet(); return; }
        if (t.dataset.sheet) {
            const actions = $('sheet')._actions || [];
            closeSheet();
            if (t.dataset.sheet !== 'cancel') actions[+t.dataset.sheet].run();
            return;
        }
        if (t.dataset.action === 'open-db') { openPicker(); return; }
        if (t.dataset.action === 'refresh-prices') { refreshPrices(); return; }
        if (t.dataset.action === 'menu') {
            openSheet({ title: 'StockTracker', actions: [
                { label: 'Update prices', run: refreshPrices },
                { label: 'Open another database file', run: openPicker },
            ] });
            return;
        }
        if (t.dataset.action === 'toggle-data') {
            state.dataOpen = !state.dataOpen;
            $('data-section').classList.toggle('open', state.dataOpen);
            t.setAttribute('aria-expanded', String(state.dataOpen));
            return;
        }
        if (t.dataset.tab) { if (t.dataset.tab !== state.tab) setTab(t.dataset.tab, true); return; }
        if (t.dataset.group) { toggleGroup(t.dataset.group); return; }
        if (t.id === 'sort-btn') {
            const keys = Object.keys(C.SORTS);
            state.sortKey = keys[(keys.indexOf(state.sortKey) + 1) % keys.length];
            renderPositions(true);
            return;
        }
        if ('type' in t.dataset) {
            state.typeFilter = t.dataset.type || null;
            renderPositions(true);
            updateChart();
            return;
        }
        if (t.dataset.sf) { if (t.dataset.sf !== state.stockFilter) { state.stockFilter = t.dataset.sf; renderAnalise(true); } return; }
        if (t.dataset.analyse) { analyse(t.dataset.analyse); return; }
        if (t.dataset.refresh) { const s = state.stocks.find(x => x.id === t.dataset.refresh); if (s) analyse(s.ticker, s.id); return; }
        const find = id => state.stocks.find(s => s.id === id);
        if (t.dataset.more) { e.preventDefault(); const s = find(t.dataset.more); if (s) stockActions(s); return; }
        if (t.dataset.fav) { const s = find(t.dataset.fav); if (s) toggleFavorite(s); return; }
        if (t.dataset.delete) { const s = find(t.dataset.delete); if (s) confirmDelete(s, true); }
    });

    // Carregar sem largar num cartão abre as mesmas opções do botão ⋯.
    let pressTimer = null, pressFired = false, pressStart = null;
    document.addEventListener('pointerdown', e => {
        const card = e.target.closest('.card[data-stock]');
        pressFired = false;
        if (!card || e.target.closest('[data-more]')) return;
        pressStart = [e.clientX, e.clientY];
        pressTimer = setTimeout(() => {
            pressFired = true;
            const s = state.stocks.find(x => x.id === card.dataset.stock);
            if (s) { if (navigator.vibrate) navigator.vibrate(15); stockActions(s); }
        }, 500);
    });
    document.addEventListener('pointermove', e => {
        if (pressTimer && pressStart && Math.hypot(e.clientX - pressStart[0], e.clientY - pressStart[1]) > 8) { clearTimeout(pressTimer); pressTimer = null; }
    });
    ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { clearTimeout(pressTimer); pressTimer = null; }));
    document.addEventListener('click', e => {
        if (pressFired && e.target.closest('.card')) { e.preventDefault(); e.stopPropagation(); pressFired = false; }
    }, true);
    document.addEventListener('contextmenu', e => { if (e.target.closest('.card')) e.preventDefault(); });

    $('db-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) openFile(f); });
    $('stock-search').addEventListener('input', e => { state.query = e.target.value; renderAnalise(false); });
    $('new-search').addEventListener('input', e => searchStocks(e.target.value));
    $('new-search').addEventListener('keydown', e => {
        if (e.key === 'Enter') { const first = document.querySelector('[data-analyse]'); if (first) analyse(first.dataset.analyse); else if (e.target.value.trim()) analyse(e.target.value.trim()); }
    });
    window.addEventListener('hashchange', () => route());

    // ── Arranque ────────────────────────────────────────────────────────────
    (async function boot() {
        try {
            state.SQL = await window.initSqlJs({ locateFile: f => 'vendor/' + f });
            const saved = await window.Storage.load().catch(() => null);
            if (saved) {
                try { setData(window.StockData.readDatabase(state.SQL, saved), saved); } catch (e) { /* cópia estragada: volta ao início */ }
            }
        } catch (e) {
            toast('Could not start the app: ' + (e && e.message ? e.message : e), 'error');
        }
        route(true);
    })();
})();
