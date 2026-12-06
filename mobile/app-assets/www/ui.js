// Ecrãs da app do telemóvel: Carteira (Ativos/Posições), Análise (lista e detalhe).
(function () {
    'use strict';
    const C = window.Calc;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const signCls = v => (Math.round(v * 100) >= 0 ? 'up' : 'down');
    const arrow = v => (Math.round(v * 100) >= 0 ? '▲' : '▼');

    const state = {
        SQL: null, positions: [], groups: [], stocks: [], dataDate: null,
        tab: 'ativos', sortKey: 'total', typeFilter: null, openTypes: new Set(), loaded: false,
        stockFilter: null, query: '', editOpen: false,
    };

    // ── Dados ───────────────────────────────────────────────────────────────
    function setData(data) {
        const now = new Date();
        state.positions = data.positions.map(p => C.computePosition(p, now));
        state.groups = C.groupByType(state.positions);
        state.stocks = data.stocks;
        state.dataDate = data.dataDate;
        // Começa com os grupos fechados: o gráfico mostra a carteira toda.
        state.openTypes = new Set();
        state.loaded = true;
        state.typeFilter = null;
        state.stockFilter = state.stocks.some(s => s.interested) ? 'fav' : 'all';
    }

    async function openFile(file) {
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const data = window.StockData.readDatabase(state.SQL, bytes);
            await window.Storage.save(bytes);
            setData(data);
            location.hash = '#carteira';
            route();
        } catch (e) {
            toast(e && e.message ? e.message : 'Não foi possível abrir o ficheiro.');
        }
    }

    function toast(msg) {
        const t = $('toast');
        t.textContent = msg;
        t.hidden = false;
        clearTimeout(toast.timer);
        toast.timer = setTimeout(() => { t.hidden = true; }, 5000);
    }

    // ── Carteira ────────────────────────────────────────────────────────────
    function fmtDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
        return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
    }

    function donut(view) {
        const slices = view.slices, sum = view.sum;
        const r = 88, circ = 2 * Math.PI * r, gap = slices.length > 1 ? 2 : 0;
        let offset = 0;
        const arcs = slices.map(s => {
            const len = Math.max(s.pct / 100 * circ - gap, 0.5);
            const el = `<circle cx="112" cy="112" r="${r}" stroke="${s.color}" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"/>`;
            offset += s.pct / 100 * circ;
            return el;
        }).join('');
        const aria = slices.map(s => `${s.label} ${C.fmtNum(s.pct, 1)} %`).join(', ');
        return `<svg width="224" height="224" viewBox="0 0 224 224" role="img" aria-label="Distribuição por categoria: ${esc(aria)}">
            <circle cx="112" cy="112" r="${r}" fill="none" stroke="#121212" stroke-width="22"/>
            <g transform="rotate(-90 112 112)" fill="none" stroke-width="22">${arcs}</g></svg>
            <div class="donut-center"><span class="label">${esc(view.title)}</span>
            <span class="value">${C.fmtEur(sum.total)}</span>
            <span class="pnl ${signCls(sum.pnl)}">${arrow(sum.pnl)} ${C.fmtSigned(sum.pnl, 2, ' €')} · ${C.fmtSigned(sum.pnlPct, 2, ' %')}</span></div>`;
    }

    function rowHtml(p) {
        const t = C.TYPES[p.type] || { badgeBg: '#1a1a1a', badgeFg: '#ffffff' };
        const badge = `<span class="badge" style="background:${t.badgeBg};color:${t.badgeFg}">${esc((p.ticker || p.name).slice(0, 6))}</span>`;
        let sub, pnl;
        if (['realestate', 'bonds'].includes(p.type)) {
            const since = fmtDate(p.startDate);
            sub = [since ? `desde ${since}` : null, Number.isFinite(p.annualReturn) ? `${C.fmtNum(p.annualReturn, 1)} % a.a.` : null, p.finalizado ? null : 'pendente'].filter(Boolean).join(' · ');
            pnl = p.finalizado ? `<span class="p ${signCls(p.pnl)}">${arrow(p.pnl)} ${C.fmtSigned(p.pnl, 2, ' €')} · ${C.fmtSigned(p.pnlPct, 2, ' %')}</span>` : '<span class="p muted">—</span>';
        } else {
            sub = `×${C.fmtUnits(p.units)}${p.reinvest ? ' · ↺' : ''}`;
            pnl = `<span class="p ${signCls(p.pnl)}">${arrow(p.pnl)} ${C.fmtSigned(p.pnl, 2, ' €')} · ${C.fmtSigned(p.pnlPct, 2, ' %')}</span>`;
        }
        return `<div class="row">${badge}<span class="info"><span class="nm">${esc(p.name)}</span><span class="sub">${esc(sub)}</span></span>
            <span class="val"><span class="v">${C.fmtEur(p.total)}</span>${pnl}</span></div>`;
    }

    function renderCarteira() {
        const sum = C.summarize(state.positions);
        const view = C.chartView(state.groups, { tab: state.tab, openTypes: [...state.openTypes], typeFilter: state.typeFilter });
        const d = fmtDate(state.dataDate);
        $('data-date').textContent = d ? `Dados de ${d}` : 'Atualizar dados';
        $('donut').innerHTML = donut(view);
        $('legend').innerHTML = view.slices.map(s => `<span><span class="dot" style="background:${s.color}"></span>${esc(s.label)} ${C.fmtNum(s.pct, 1)} %</span>`).join('');

        $('tab-ativos').setAttribute('aria-selected', String(state.tab === 'ativos'));
        $('tab-posicoes').setAttribute('aria-selected', String(state.tab === 'posicoes'));
        $('panel-ativos').hidden = state.tab !== 'ativos';
        $('panel-posicoes').hidden = state.tab !== 'posicoes';

        if (!state.positions.length) {
            $('panel-ativos').innerHTML = '<p class="empty">A base de dados não tem posições.</p>';
            $('positions-list').innerHTML = '<p class="empty">A base de dados não tem posições.</p>';
        } else {
            $('panel-ativos').innerHTML = state.groups.map(g => {
                const closed = !state.openTypes.has(g.type);
                return `<button type="button" class="group-head" data-group="${g.type}" aria-expanded="${!closed}">
                    <span class="name"><span class="dot" style="background:${g.color}"></span>${esc(g.label)} <span class="count">· ${g.count}</span></span>
                    <span class="meta">${C.fmtEur(g.total)} <span class="pct ${signCls(g.pnl)}">${C.fmtSigned(g.pnlPct, 2, ' %')}</span><span class="chev">${closed ? '▸' : '▾'}</span></span>
                </button>${closed ? '' : g.items.map(rowHtml).join('')}`;
            }).join('');

            $('since-start').innerHTML = `Desde o início <span class="${signCls(sum.pnl)}">${C.fmtSigned(sum.pnlPct, 2, ' %')}</span>`;
            $('sort-label').textContent = C.SORTS[state.sortKey].label;
            const chips = [{ type: null, label: `Todos · ${state.positions.length}` }].concat(state.groups.map(g => ({ type: g.type, label: g.label })));
            $('type-filters').innerHTML = chips.map(c => `<button type="button" class="chip" data-type="${c.type || ''}" aria-pressed="${state.typeFilter === c.type}">${esc(c.label)}</button>`).join('');
            const list = state.typeFilter ? state.positions.filter(p => p.type === state.typeFilter) : state.positions;
            $('positions-list').innerHTML = C.sortPositions(list, state.sortKey).map(rowHtml).join('');
        }
    }

    // ── Análise ─────────────────────────────────────────────────────────────
    const vcls = v => (v ? 'v-' + v : 'v-none');
    const SHORT = { good: 'Barata', neutral: 'Justa', bad: 'Cara' };
    const ICON = {
        good: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3fe0b5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-label="Cumpre"><path d="M5 12l5 5 9-10"/></svg>',
        warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f7c24d" stroke-width="2.6" stroke-linecap="round" aria-label="Quase"><path d="M12 6v8M12 18v.5"/></svg>',
        bad:  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff8080" stroke-width="2.6" stroke-linecap="round" aria-label="Não cumpre"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        none: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5c5c5c" stroke-width="2.6" stroke-linecap="round" aria-label="Sem dados"><path d="M6 12h12"/></svg>',
    };

    function visibleStocks() {
        const q = state.query.trim().toLowerCase();
        return state.stocks
            .filter(s => state.stockFilter !== 'fav' || s.interested)
            .filter(s => !q || s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
            .sort((a, b) => (b.interested - a.interested) || a.ticker.localeCompare(b.ticker));
    }

    function renderAnalise() {
        const favs = state.stocks.filter(s => s.interested).length;
        $('stock-filters').innerHTML =
            `<button type="button" class="chip" data-sf="fav" aria-pressed="${state.stockFilter === 'fav'}">★ Favoritas · ${favs}</button>` +
            `<button type="button" class="chip" data-sf="all" aria-pressed="${state.stockFilter === 'all'}">Todas · ${state.stocks.length}</button>`;
        const list = visibleStocks();
        const card = s => {
            const score = C.healthScore(s);
            const scoreCls = score.total === 0 ? 'none' : score.good === score.total ? 'good' : score.good >= score.total - 1 ? 'warn' : 'bad';
            const metrics = C.ratios(s).filter(r => r.mini).map(r =>
                `<span class="metric"><span class="ml">${r.label}</span><span class="mv t-${r.verdict || 'none'}">${C.fmtValue(r.kind, r.value)}</span></span>`).join('');
            return `<a class="card" href="#analise/${encodeURIComponent(s.id)}">
                <span class="card-top">
                    <span class="avatar">${esc((s.ticker || '?').split('.')[0].slice(0, 4))}</span>
                    <span class="who"><span class="tk">${esc(s.ticker || '—')}</span><span class="cn">${esc(s.name)}</span></span>
                    <span class="right"><span class="pr">${Number.isFinite(s.price) ? C.fmtEur(s.price) : '—'}</span>
                        <span class="score v-${scoreCls}">${score.total ? `Saúde ${score.good}/${score.total}` : 'Sem saúde'}</span></span>
                </span>
                <span class="metrics">${metrics}</span>
            </a>`;
        };
        const section = (title, items) => items.length ? `<h2 class="list-title">${title}<span>${items.length}</span></h2>${items.map(card).join('')}` : '';
        let html;
        if (!list.length) html = `<p class="empty">${state.stocks.length ? 'Nenhuma ação corresponde.' : 'A base de dados não tem ações analisadas.'}</p>`;
        else if (state.stockFilter === 'all') html = section('Favoritas', list.filter(s => s.interested)) + section('Outras', list.filter(s => !s.interested));
        else html = list.map(card).join('');
        $('stock-cards').innerHTML = html;
    }

    function renderDetalhe(id) {
        const s = state.stocks.find(x => x.id === id);
        const el = $('view-detalhe');
        if (!s) { location.hash = '#analise'; return; }
        const rs = C.ratios(s);
        const hs = C.health(s);
        const score = C.healthScore(s);
        const g = C.growthUsed(s);
        const back = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
        const fmt2 = v => C.fmtValue('plain', v);
        const pct = v => C.fmtValue('pct', v);
        el.innerHTML = `
        <header class="detail-head">
            <a class="icon-btn" href="#analise" aria-label="Voltar à lista">${back}</a>
            <span class="title"><h1>${esc(s.ticker || '—')}</h1><span class="sub">${esc(s.name)}</span></span>
            ${s.interested ? '<span class="fav-pill">★ Favorita</span>' : ''}
        </header>
        <div class="price-line"><span class="big">${Number.isFinite(s.price) ? C.fmtEur(s.price) : '—'}</span>${s.fxWarning ? `<span class="muted small">${esc(s.fxWarning)}</span>` : ''}</div>
        <div class="detail-body">
            <section>
                <h2 class="sec-title">VALORIZAÇÃO</h2>
                <div class="tiles">${rs.map(r => `<div class="tile"><span class="lb">${r.label}</span><span class="vl">${C.fmtValue(r.kind, r.value)}</span><span class="vd ${vcls(r.verdict)}">${r.verdict ? SHORT[r.verdict] : 'Sem dados'}</span></div>`).join('')}</div>
            </section>
            <section class="box">
                <h2 class="sec-title" style="margin-bottom:4px">SAÚDE FINANCEIRA <span class="${score.total && score.good === score.total ? 'up' : ''}">${score.total ? `${score.good}/${score.total}` : '—'}</span></h2>
                ${hs.map(h => `<div class="check">${ICON[h.verdict || 'none']}<span class="lb">${h.label}</span>${h.kind === 'pills'
                    ? `<span class="pills">${h.pills.length ? h.pills.map(p => `<span class="${vcls(p.cls === 'neutral' ? null : p.cls)}">${p.year}</span>`).join('') : '<span class="v-none">—</span>'}</span>`
                    : `<span class="vl">${C.fmtValue(h.kind, h.value)}</span>`}</div>`).join('')}
            </section>
            <button type="button" class="toggle" data-action="toggle-data" aria-expanded="${state.editOpen}">Dados e histórico <span class="muted">${state.editOpen ? 'fechar ▴' : 'ver ▾'}</span></button>
            ${state.editOpen ? `
            <section class="box">
                <dl class="kv">
                    <dt>EPS (ttm)</dt><dd>${fmt2(s.eps)} €</dd>
                    <dt>EPS do próximo ano</dt><dd>${fmt2(s.epsNextY)} €</dd>
                    <dt>Receita por ação</dt><dd>${fmt2(s.salesPerShare)} €</dd>
                    <dt>Dividend yield</dt><dd>${pct(s.dividendYield)}</dd>
                    <dt>Crescimento usado (${g.source === 'manual' ? 'manual' : 'histórico'})</dt><dd>${C.fmtValue('growth', g.value)}</dd>
                    <dt>ROE</dt><dd>${pct(s.roe)}</dd>
                    <dt>Margem líquida</dt><dd>${pct(s.profitMargin)}</dd>
                    <dt>Margem bruta</dt><dd>${pct(s.grossMargin)}</dd>
                </dl>
                ${s.history.length ? `<table class="hist"><thead><tr><th>Ano</th><th>EPS</th><th>Receita/ação</th><th>FCF/ação</th></tr></thead><tbody>
                    ${s.history.slice().sort((a, b) => b.year - a.year).map(h => `<tr><td>${h.year}</td><td>${fmt2(h.eps)}</td><td>${fmt2(h.salesPerShare)}</td><td>${fmt2(h.freeCashFlowPerShare)}</td></tr>`).join('')}
                </tbody></table>` : '<p class="muted small">Sem histórico. Atualiza esta ação no computador.</p>'}
                <p class="muted small" style="margin:0 0 10px">Para editar, usa a app no computador.</p>
            </section>` : ''}
        </div>`;
    }

    // ── Navegação ───────────────────────────────────────────────────────────
    function show(viewId, nav) {
        ['view-welcome', 'view-carteira', 'view-analise', 'view-detalhe'].forEach(v => { $(v).hidden = v !== viewId; });
        $('bottom-nav').hidden = viewId === 'view-welcome';
        document.querySelectorAll('.bottom-nav a').forEach(a => {
            if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        });
    }

    function route() {
        if (!state.loaded) { show('view-welcome'); return; }
        const parts = location.hash.replace(/^#/, '').split('/');
        if (parts[0] === 'analise' && parts[1]) {
            show('view-detalhe', 'analise');
            renderDetalhe(decodeURIComponent(parts[1]));
            window.scrollTo(0, 0);
        } else if (parts[0] === 'analise') {
            state.editOpen = false;
            show('view-analise', 'analise');
            renderAnalise();
        } else {
            show('view-carteira', 'carteira');
            renderCarteira();
        }
    }

    // ── Eventos ─────────────────────────────────────────────────────────────
    document.addEventListener('click', e => {
        const t = e.target.closest('[data-action],[data-tab],[data-group],[data-type],[data-sf],#sort-btn');
        if (!t) return;
        if (t.dataset.action === 'open-db') { $('db-file').value = ''; $('db-file').click(); return; }
        if (t.dataset.action === 'toggle-data') { state.editOpen = !state.editOpen; route(); return; }
        if (t.dataset.tab) { state.tab = t.dataset.tab; renderCarteira(); return; }
        if (t.dataset.group) {
            const g = t.dataset.group;
            if (state.openTypes.has(g)) state.openTypes.delete(g); else state.openTypes.add(g);
            renderCarteira();
            return;
        }
        if (t.id === 'sort-btn') {
            const keys = Object.keys(C.SORTS);
            state.sortKey = keys[(keys.indexOf(state.sortKey) + 1) % keys.length];
            renderCarteira();
            return;
        }
        if ('type' in t.dataset) { state.typeFilter = t.dataset.type || null; renderCarteira(); return; }
        if (t.dataset.sf) { state.stockFilter = t.dataset.sf; renderAnalise(); }
    });
    $('db-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) openFile(f); });
    $('stock-search').addEventListener('input', e => { state.query = e.target.value; renderAnalise(); });
    window.addEventListener('hashchange', route);

    // ── Arranque ────────────────────────────────────────────────────────────
    (async function boot() {
        try {
            state.SQL = await window.initSqlJs({ locateFile: f => 'vendor/' + f });
            const saved = await window.Storage.load().catch(() => null);
            if (saved) {
                try { setData(window.StockData.readDatabase(state.SQL, saved)); } catch (e) { /* cópia estragada: volta ao início */ }
            }
        } catch (e) {
            toast('Não foi possível iniciar a app: ' + (e && e.message ? e.message : e));
        }
        route();
    })();
})();
