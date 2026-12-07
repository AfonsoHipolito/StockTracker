// Cálculos da Carteira e da Análise para a app do telemóvel (só leitura).
// As regras são as mesmas de webapp/views/portfolio.html e webapp/views/analysis.html,
// para os números baterem certo com a app do computador.
(function (root) {
    'use strict';

    // ── Carteira ──────────────────────────────────────────────────────────────
    const TYPES = {
        etf:        { label: 'ETFs',        color: '#3d9be9', badgeBg: '#0d2035', badgeFg: '#7cbcf2' },
        stock:      { label: 'Stocks',       color: '#00c096', badgeBg: '#0a2a20', badgeFg: '#5fe0bd' },
        commodity:  { label: 'Commodities',        color: '#f0a500', badgeBg: '#2a1e00', badgeFg: '#f7c24d' },
        crypto:     { label: 'Crypto',      color: '#ff9999', badgeBg: '#2a0a0d', badgeFg: '#ffb3b3' },
        realestate: { label: 'Real Estate', color: '#c060ff', badgeBg: '#1a0a2a', badgeFg: '#d9a3ff' },
        bonds:      { label: 'Bonds',  color: '#5c8bd6', badgeBg: '#0a2020', badgeFg: '#9dbbe8' },
    };
    const FIXED_INCOME = ['realestate', 'bonds'];

    // Igual a computePosition() de portfolio.html. `now` existe para os testes.
    function computePosition(p, now = new Date()) {
        const out = Object.assign({}, p);
        if (FIXED_INCOME.includes(p.type)) {
            let months = p.investmentMonths || 0;
            if (p.startDate) months = (now - new Date(p.startDate)) / (1000 * 60 * 60 * 24 * 30.44);
            const invested = p.investedAmount || 0;
            if (p.finalizado) {
                out.total  = invested * (1 + (p.annualReturn || 0) / 100 * months / 12);
                out.pnl    = out.total - invested;
                out.pnlPct = (p.annualReturn || 0) * months / 12;
            } else {
                out.total = invested; out.pnl = 0; out.pnlPct = 0;
            }
            out.cost = invested;
        } else {
            const units = p.units || 0, cur = p.currentPrice || 0, avg = p.avgBuyPrice || 0;
            out.total  = units * cur;
            out.cost   = units * avg;
            out.pnl    = (cur - avg) * units;
            out.pnlPct = avg > 0 ? (cur / avg - 1) * 100 : 0;
        }
        return out;
    }

    function summarize(positions) {
        const total = positions.reduce((s, p) => s + p.total, 0);
        const pnl   = positions.reduce((s, p) => s + p.pnl, 0);
        const cost  = total - pnl;
        return { total, pnl, pnlPct: cost > 0 ? pnl / cost * 100 : 0, count: positions.length };
    }

    // Grupos por tipo, do maior para o menor; dentro de cada grupo, por valor.
    function groupByType(positions) {
        const groups = {};
        positions.forEach(p => { (groups[p.type] = groups[p.type] || []).push(p); });
        return Object.keys(groups)
            .map(type => {
                const items = groups[type].slice().sort((a, b) => b.total - a.total);
                return Object.assign({ type, items }, TYPES[type] || { label: type, color: '#888888' }, summarize(items));
            })
            .sort((a, b) => b.total - a.total);
    }

    // Fatias do gráfico circular (só valores positivos).
    function chartSlices(groups) {
        const total = groups.reduce((s, g) => s + Math.max(g.total, 0), 0);
        return groups
            .filter(g => g.total > 0)
            .map(g => ({ type: g.type, label: g.label, color: g.color, value: g.total, pct: total > 0 ? g.total / total * 100 : 0 }));
    }

    // Tons de uma cor: do tom base para mais claro, para distinguir posições da mesma categoria.
    function shade(hex, i, n) {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
        if (!m || n <= 1) return hex;
        const t = i / (n - 1) * 0.6; // até 60% em direção ao branco
        const ch = c => Math.round(parseInt(c, 16) + (255 - parseInt(c, 16)) * t).toString(16).padStart(2, '0');
        return '#' + ch(m[1]) + ch(m[2]) + ch(m[3]);
    }

    function positionSlices(items, color, max = 7) {
        const sorted = items.filter(p => p.total > 0).sort((a, b) => b.total - a.total);
        const top = sorted.slice(0, max);
        const rest = sorted.slice(max);
        const parts = top.map(p => ({ label: p.ticker || p.name, value: p.total }));
        if (rest.length) parts.push({ label: 'Other', value: rest.reduce((s, p) => s + p.total, 0) });
        const total = parts.reduce((s, x) => s + x.value, 0);
        return parts.map((x, i) => Object.assign(x, { color: shade(color, i, parts.length), pct: total > 0 ? x.value / total * 100 : 0 }));
    }

    // O que o gráfico mostra, conforme a aba e o que está aberto ou filtrado.
    //  Ativos:   nada aberto → todas as categorias; uma aberta → as posições dela;
    //            várias abertas → só essas categorias.
    //  Posições: sem filtro → todas as categorias; com filtro → as posições dessa categoria.
    function chartView(groups, { tab = 'ativos', openTypes = [], typeFilter = null } = {}) {
        const open = new Set(openTypes);
        const one = type => {
            const g = groups.find(x => x.type === type);
            if (!g) return null;
            return { title: g.label, slices: positionSlices(g.items, g.color), sum: summarize(g.items) };
        };
        if (tab === 'posicoes' && typeFilter) return one(typeFilter) || chartView(groups);
        const chosen = tab === 'ativos' ? groups.filter(g => open.has(g.type)) : [];
        if (chosen.length === 1) return one(chosen[0].type);
        const shown = chosen.length ? chosen : groups;
        return {
            title: chosen.length ? `${chosen.length} categories` : 'Total value',
            slices: chartSlices(shown),
            sum: summarize([].concat(...shown.map(g => g.items))),
        };
    }

    const SORTS = {
        total:  { label: 'Value',       key: p => p.total },
        pnl:    { label: 'P/L €', key: p => p.pnl },
        pnlPct: { label: 'P/L %', key: p => p.pnlPct },
    };
    function sortPositions(positions, sortKey = 'total') {
        const k = (SORTS[sortKey] || SORTS.total).key;
        return positions.slice().sort((a, b) => k(b) - k(a));
    }

    // ── Análise (igual a analysis.html) ──────────────────────────────────────
    const THRESHOLDS = { pe: { low: 15, high: 25 }, peg: { low: 1, high: 2 }, pegy: { low: 1, high: 2 }, ps: { low: 1, high: 4 } };
    const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : NaN;

    function calcCAGR(history, field) {
        const rows = (history || []).filter(r => r.year && r[field] > 0).sort((a, b) => a.year - b.year);
        if (rows.length < 2) return NaN;
        const first = rows[0], last = rows[rows.length - 1];
        const years = last.year - first.year;
        if (years <= 0) return NaN;
        return (Math.pow(last[field] / first[field], 1 / years) - 1) * 100;
    }
    function growthUsed(s) {
        const manual = parseFloat(s.manualGrowth);
        if (Number.isFinite(manual) && manual > 0) return { value: manual, source: 'manual' };
        const cagr = calcCAGR(s.history, 'eps');
        return Number.isFinite(cagr) && cagr > 0 ? { value: cagr, source: 'historico' } : { value: NaN, source: null };
    }
    function calcPE(s)  { const p = num(s.price), e = num(s.eps);       return p >= 0 && e > 0 ? p / e : NaN; }
    function calcForwardPE(s) { const p = num(s.price), e = num(s.epsNextY); return p >= 0 && e > 0 ? p / e : NaN; }
    function calcPS(s)  { const p = num(s.price), v = num(s.salesPerShare); return p >= 0 && v > 0 ? p / v : NaN; }
    function calcPEG(s) { const pe = calcPE(s), g = growthUsed(s).value; return Number.isFinite(pe) && g > 0 ? pe / g : NaN; }
    function calcPEGForward(s) { const f = calcForwardPE(s), g = growthUsed(s).value; return Number.isFinite(f) && g > 0 ? f / g : NaN; }
    function calcPEGY(s) {
        const pe = calcPE(s), g = growthUsed(s).value;
        const d = (Number.isFinite(g) ? g : 0) + (s.dividendYield || 0);
        return Number.isFinite(pe) && d > 0 ? pe / d : NaN;
    }

    // 'good' | 'neutral' | 'bad' | null — igual a verdictFor().
    function ratioVerdict(key, value) {
        const th = THRESHOLDS[key];
        if (!th || !Number.isFinite(value)) return null;
        if (value < th.low)  return 'good';
        if (value > th.high) return 'bad';
        return 'neutral';
    }

    const RATIOS = [
        { key: 'pe',         label: 'P/E',     th: 'pe',   kind: 'multiple', compute: calcPE,         mini: true },
        { key: 'peForward',  label: 'Fwd P/E', th: 'pe',   kind: 'multiple', compute: calcForwardPE,  mini: false },
        { key: 'ps',         label: 'P/S',     th: 'ps',   kind: 'multiple', compute: calcPS,         mini: true },
        { key: 'peg',        label: 'PEG',     th: 'peg',  kind: 'plain',    compute: calcPEG,        mini: true },
        { key: 'pegForward', label: 'PEG Fwd', th: 'peg',  kind: 'plain',    compute: calcPEGForward, mini: false },
        { key: 'pegy',       label: 'PEGY',    th: 'pegy', kind: 'plain',    compute: calcPEGY,       mini: true },
    ];
    function ratios(s) {
        return RATIOS.map(r => { const v = r.compute(s); return { key: r.key, label: r.label, kind: r.kind, mini: r.mini, value: v, verdict: ratioVerdict(r.th, v) }; });
    }

    function calcCurrentRatio(s) { const a = num(s.currentAssets), l = num(s.currentLiabilities); return Number.isFinite(a) && l > 0 ? a / l : NaN; }
    function cashFlowRows(h) { return (h || []).filter(r => r.year && Number.isFinite(num(r.freeCashFlowPerShare))).sort((a, b) => a.year - b.year); }
    function latestCashFlow(h) { const r = cashFlowRows(h); return r.length ? r[r.length - 1].freeCashFlowPerShare : NaN; }
    function tierVerdict(value, threshold, direction, tolerance = 0.10) {
        if (!Number.isFinite(value)) return null;
        if (direction === 'gte') {
            if (value >= threshold) return 'good';
            if (value >= threshold * (1 - tolerance)) return 'warn';
            return 'bad';
        }
        if (value <= threshold) return 'good';
        if (value <= threshold * (1 + tolerance)) return 'warn';
        return 'bad';
    }
    function debtEquityVerdict(v) { if (!Number.isFinite(v)) return null; if (v < 0.5) return 'good'; if (v <= 1) return 'warn'; return 'bad'; }
    function fcfYearPills(h) {
        const rows = (h || []).filter(r => r.year).sort((a, b) => a.year - b.year);
        return rows.map((r, i) => {
            const v = num(r.freeCashFlowPerShare);
            let cls = 'neutral';
            if (Number.isFinite(v)) {
                if (i === 0) cls = v > 0 ? 'good' : 'bad';
                else { const prev = num(rows[i - 1].freeCashFlowPerShare); cls = Number.isFinite(prev) ? (v > prev ? 'good' : 'bad') : 'neutral'; }
            }
            return { year: r.year, value: v, cls };
        });
    }
    function cashFlowTrendVerdict(h) {
        const pills = fcfYearPills(h).filter(p => p.cls !== 'neutral');
        if (pills.length < 2) return null;
        const good = pills.filter(p => p.cls === 'good').length;
        if (good === pills.length) return 'good';
        if (good >= pills.length - 1) return 'warn';
        return 'bad';
    }

    function health(s) {
        const fcf = latestCashFlow(s.history);
        const revenue = calcCAGR(s.history, 'salesPerShare');
        const cr = calcCurrentRatio(s);
        return [
            { key: 'currentRatio',  label: 'Current ratio',            value: cr,                kind: 'multiple', verdict: tierVerdict(cr, 1, 'gte') },
            { key: 'operMargin',    label: 'Operating margin',       value: num(s.operMargin), kind: 'pct',      verdict: tierVerdict(num(s.operMargin), 15, 'gte') },
            { key: 'debtEquity',    label: 'Debt / equity', value: num(s.debtToEquity), kind: 'plain',  verdict: debtEquityVerdict(num(s.debtToEquity)) },
            { key: 'revenueGrowth', label: 'Revenue growth',   value: revenue,           kind: 'growth',   verdict: tierVerdict(revenue, 9, 'gte') },
            { key: 'fcfPositive',   label: 'Free cash flow',           value: fcf,               kind: 'perShare', verdict: Number.isFinite(fcf) ? (fcf > 0 ? 'good' : 'bad') : null },
            { key: 'fcfTrend',      label: 'FCF trend',         value: null,              kind: 'pills',    verdict: cashFlowTrendVerdict(s.history), pills: fcfYearPills(s.history) },
        ];
    }
    function healthScore(s) {
        const v = health(s).map(h => h.verdict).filter(Boolean);
        return { good: v.filter(x => x === 'good').length, total: v.length };
    }

    // ── Formatação (pt-PT) ───────────────────────────────────────────────────
    function fmtNum(v, decimals) {
        if (!Number.isFinite(v)) return '—';
        const fixed = Math.abs(v).toFixed(decimals);
        const [int, dec] = fixed.split('.');
        const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return (v < 0 ? '−' : '') + grouped + (dec ? '.' + dec : '');
    }
    const fmtEur = v => (Number.isFinite(v) && v < 0 ? '−€' : '€') + fmtNum(Math.abs(v), 2);
    // Signed money and percentages: +€87.77, −€779.87, +5.02%.
    function fmtEurSigned(v) {
        if (!Number.isFinite(v)) return '—';
        return (Number(v.toFixed(2)) >= 0 ? '+€' : '−€') + fmtNum(Math.abs(v), 2);
    }
    const fmtPctSigned = (v, decimals = 2) => fmtSigned(v, decimals, '%');
    function fmtSigned(v, decimals, suffix) {
        if (!Number.isFinite(v)) return '—';
        // Arredonda antes de escolher o sinal, para −0,001 aparecer como +0,00.
        return (Number(v.toFixed(decimals)) >= 0 ? '+' : '−') + fmtNum(Math.abs(v), decimals) + suffix;
    }
    function fmtUnits(n) {
        if (!Number.isFinite(n)) return '—';
        return n.toFixed(6).replace(/\.?0+$/, '');
    }
    function fmtValue(kind, v) {
        if (!Number.isFinite(v)) return '—';
        switch (kind) {
            case 'multiple': return fmtNum(v, v >= 100 ? 1 : 2) + '×';
            case 'pct':      return fmtNum(v, 1) + '%';
            case 'growth':   return fmtSigned(v, 1, '%/yr');
            case 'perShare': return '€' + fmtNum(v, 2) + '/share';
            default:         return fmtNum(v, 2);
        }
    }

    const api = {
        TYPES, computePosition, summarize, groupByType, chartSlices, chartView, SORTS, sortPositions,
        calcCAGR, growthUsed, calcPE, calcForwardPE, calcPS, calcPEG, calcPEGForward, calcPEGY,
        ratioVerdict, ratios, health, healthScore,
        fmtNum, fmtEur, fmtEurSigned, fmtPctSigned, fmtSigned, fmtUnits, fmtValue,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
