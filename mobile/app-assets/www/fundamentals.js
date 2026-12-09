// "Analyse a new stock" on the phone, following server.py (_handle_analysis_fundamentals).
// Primary source: Yahoo's quoteSummary (the same data yfinance's Ticker.info uses), which needs
// a session crumb that the Android app obtains. If that is refused, the values are worked out
// from Yahoo's financial statements (fundamentals-timeseries), which need no session.
(function (root) {
    'use strict';
    const Y1 = 'https://query1.finance.yahoo.com', Y2 = 'https://query2.finance.yahoo.com';
    const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
    const raw = o => (o && typeof o === 'object' ? num(o.raw) : num(o));
    const round = (v, d = 4) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

    function searchUrl(q) { return `${Y2}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0`; }
    function parseSearch(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        return ((data && data.quotes) || [])
            .filter(r => r.quoteType === 'EQUITY' && r.symbol)
            .map(r => ({ symbol: r.symbol, name: r.longname || r.shortname || r.symbol, exchange: r.exchDisp || r.exchange || '' }));
    }

    const chartUrl = (sym, extra = '') => `${Y1}/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d${extra}`;
    const summaryUrl = sym => `${Y2}/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=price,summaryDetail,defaultKeyStatistics,financialData&crumb={crumb}`;

    const TS_TYPES = [
        'annualTotalRevenue', 'annualOperatingRevenue', 'annualDilutedEPS', 'annualBasicEPS', 'annualDilutedAverageShares', 'annualBasicAverageShares',
        'annualDilutedNIAvailtoComStockholders', 'annualNetIncomeCommonStockholders', 'annualFreeCashFlow',
        'annualOrdinarySharesNumber', 'annualShareIssued', 'annualCurrentAssets', 'annualCurrentLiabilities',
        'quarterlyOrdinarySharesNumber', 'quarterlyStockholdersEquity', 'quarterlyTotalDebt',
        'trailingTotalRevenue', 'trailingNetIncomeCommonStockholders', 'trailingOperatingIncome', 'trailingGrossProfit',
    ];
    function timeseriesUrl(sym, nowSec) {
        return `${Y2}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?symbol=${encodeURIComponent(sym)}` +
            `&type=${TS_TYPES.join(',')}&period1=1483228800&period2=${nowSec}`;
    }

    // { type: [{year, date, value}] } sorted by date.
    function parseTimeseries(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        const out = {};
        ((data && data.timeseries && data.timeseries.result) || []).forEach(r => {
            const type = r.meta && r.meta.type && r.meta.type[0];
            if (!type) return;
            out[type] = (r[type] || []).filter(x => x && x.reportedValue && num(x.reportedValue.raw) != null)
                .map(x => ({ date: x.asOfDate, year: Number(String(x.asOfDate).slice(0, 4)), value: x.reportedValue.raw }))
                .sort((a, b) => a.date.localeCompare(b.date));
        });
        return out;
    }
    const latest = (ts, type) => { const a = ts[type] || []; return a.length ? a[a.length - 1].value : null; };
    const byYear = (ts, type) => { const m = {}; (ts[type] || []).forEach(x => { m[x.year] = x.value; }); return m; };

    // Same rules as server.py _yf_fetch_history (after the 2026 fix): reported EPS and average
    // shares win; otherwise year-end shares from the balance sheet and EPS from net income.
    function historyFrom(ts, fx) {
        const rev = { ...byYear(ts, 'annualOperatingRevenue'), ...byYear(ts, 'annualTotalRevenue') }, fcf = byYear(ts, 'annualFreeCashFlow');
        const epsD = byYear(ts, 'annualDilutedEPS'), epsB = byYear(ts, 'annualBasicEPS');
        const shD = byYear(ts, 'annualDilutedAverageShares'), shB = byYear(ts, 'annualBasicAverageShares');
        const shO = byYear(ts, 'annualOrdinarySharesNumber'), shI = byYear(ts, 'annualShareIssued');
        const niD = byYear(ts, 'annualDilutedNIAvailtoComStockholders'), niC = byYear(ts, 'annualNetIncomeCommonStockholders');
        const years = [...new Set([].concat(...[rev, fcf, epsD, epsB, niD, niC].map(m => Object.keys(m))))].map(Number).sort();
        const first = (...vals) => vals.find(v => v != null && v !== 0) ?? null;
        return years.map(year => {
            const shares = first(shD[year], shB[year], shO[year], shI[year]);
            let eps = first(epsD[year], epsB[year]);
            if (eps == null && shares) { const ni = first(niD[year], niC[year]); eps = ni != null ? ni / shares : null; }
            const sps = rev[year] != null && shares ? rev[year] / shares : null;
            const fps = fcf[year] != null && shares ? fcf[year] / shares : null;
            if (eps == null && sps == null && fps == null) return null;
            return { year, eps: round(eps != null ? eps * fx : null), salesPerShare: round(sps != null ? sps * fx : null), freeCashFlowPerShare: round(fps != null ? fps * fx : null) };
        }).filter(Boolean);
    }

    function parseChartMeta(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        const err = data && data.chart && data.chart.error;
        if (err) throw new Error(err.description || err.code || 'Yahoo error');
        const r = data && data.chart && data.chart.result && data.chart.result[0];
        if (!r || !r.meta) throw new Error('Ticker not found');
        const divs = r.events && r.events.dividends ? Object.values(r.events.dividends) : [];
        return { meta: r.meta, dividends12m: divs.reduce((s, d) => s + (num(d.amount) || 0), 0) };
    }

    function parseSummary(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        const r = data && data.quoteSummary && data.quoteSummary.result && data.quoteSummary.result[0];
        if (!r) throw new Error((data && data.quoteSummary && data.quoteSummary.error && data.quoteSummary.error.description) || 'No summary');
        return r;
    }

    // Builds the stock exactly as the PC stores it (values in EUR, percentages as %).
    // fetchText(url) → Promise<string>; Yahoo requests that need the session carry {crumb}.
    async function fetchFundamentals(symbol, fetchText, { now = Date.now() } = {}) {
        const sym = symbol.trim().toUpperCase();
        const [chartTxt, tsTxt, sumTxt] = await Promise.all([
            fetchText(chartUrl(sym, '&events=div')),
            fetchText(timeseriesUrl(sym, Math.floor(now / 1000))).catch(() => null),
            fetchText(summaryUrl(sym)).catch(() => null),
        ]);
        const { meta, dividends12m } = parseChartMeta(chartTxt);
        const ts = tsTxt ? parseTimeseries(tsTxt) : {};
        let sum = null;
        try { if (sumTxt) sum = parseSummary(sumTxt); } catch (e) { sum = null; }

        const p = (sum && sum.price) || {}, sd = (sum && sum.summaryDetail) || {}, ks = (sum && sum.defaultKeyStatistics) || {}, fd = (sum && sum.financialData) || {};
        const currency = String(p.currency || meta.currency || 'USD').toUpperCase();

        let fx = 1, fxWarning = null, fxRate = null;
        if (currency !== 'EUR') {
            try {
                fx = parseChartMeta(await fetchText(chartUrl(`${currency}EUR=X`))).meta.regularMarketPrice;
                if (!num(fx)) throw new Error('no rate');
                fxRate = fx;
                fxWarning = `Original data in ${currency}, converted to EUR at ${fx.toFixed(6)}.`;
            } catch (e) {
                fx = 1;
                fxWarning = `Could not convert ${currency}→EUR — values in the original currency (${currency}).`;
            }
        }
        const money = v => (v == null ? null : round(v * fx));
        const pct = v => (v == null ? null : round(v * 100, 2));

        // From the financial statements (used when the summary is missing a value).
        const shares = latest(ts, 'quarterlyOrdinarySharesNumber') ?? latest(ts, 'annualOrdinarySharesNumber');
        const revT = latest(ts, 'trailingTotalRevenue'), niT = latest(ts, 'trailingNetIncomeCommonStockholders');
        const equity = latest(ts, 'quarterlyStockholdersEquity'), debt = latest(ts, 'quarterlyTotalDebt');
        const priceNow = raw(fd.currentPrice) ?? raw(p.regularMarketPrice) ?? num(meta.regularMarketPrice);
        const derived = {
            eps: niT != null && shares ? niT / shares : null,
            sps: revT != null && shares ? revT / shares : null,
            roe: niT != null && equity ? niT / equity : null,
            profit: niT != null && revT ? niT / revT : null,
            oper: latest(ts, 'trailingOperatingIncome') != null && revT ? latest(ts, 'trailingOperatingIncome') / revT : null,
            gross: latest(ts, 'trailingGrossProfit') != null && revT ? latest(ts, 'trailingGrossProfit') / revT : null,
            de: debt != null && equity ? debt / equity : null,
            dy: priceNow ? dividends12m / priceNow : null,
        };

        const dyRaw = raw(sd.dividendYield);
        const deRaw = raw(fd.debtToEquity);
        const ca = latest(ts, 'annualCurrentAssets'), cl = latest(ts, 'annualCurrentLiabilities');
        return {
            ticker: (p.symbol || meta.symbol || sym).toUpperCase(),
            name: p.longName || p.shortName || meta.longName || meta.shortName || sym,
            price: money(priceNow),
            eps: money(raw(ks.trailingEps) ?? derived.eps),
            epsNextY: money(raw(ks.forwardEps)),
            salesPerShare: money(raw(fd.revenuePerShare) ?? derived.sps),
            dividendYield: dyRaw != null ? pct(dyRaw) : (derived.dy != null ? pct(derived.dy) : 0),
            roe: pct(raw(fd.returnOnEquity) ?? derived.roe),
            profitMargin: pct(raw(fd.profitMargins) ?? derived.profit),
            operMargin: pct(raw(fd.operatingMargins) ?? derived.oper),
            grossMargin: pct(raw(fd.grossMargins) ?? derived.gross),
            currentAssets: money(ca),
            currentLiabilities: money(cl),
            debtToEquity: deRaw != null ? round(deRaw / 100) : round(derived.de),
            history: historyFrom(ts, fx),
            sourceCurrency: currency,
            fxRate,
            fxWarning,
            source: sum ? 'summary' : 'statements',
        };
    }

    const api = { searchUrl, parseSearch, parseTimeseries, historyFrom, fetchFundamentals, summaryUrl, chartUrl, timeseriesUrl };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Fundamentals = api;
})(typeof window !== 'undefined' ? window : globalThis);
