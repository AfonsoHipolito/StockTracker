// Price refresh, following server.py (_handle_all_prices): the latest Yahoo Finance price for
// each position with a Yahoo symbol, converted from USD to EUR with EURUSD=X, rounded to 4 places.
(function (root) {
    'use strict';
    const FIXED_INCOME = ['realestate', 'bonds'];

    function chartUrl(symbol) {
        return 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?range=1d&interval=1d';
    }

    // Reads Yahoo's chart answer → { price, currency } or throws with a short reason.
    function parseChart(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        const err = data && data.chart && data.chart.error;
        if (err) throw new Error(err.description || err.code || 'Yahoo error');
        const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
        const price = meta && Number(meta.regularMarketPrice);
        if (!Number.isFinite(price)) throw new Error('No price returned');
        return { price, currency: String(meta.currency || '').toUpperCase() };
    }

    function trackedPositions(positions) {
        return positions.filter(p => (p.yfSymbol || '').trim() && p.isin && !FIXED_INCOME.includes(p.type));
    }

    function toEur(quote, position, eurUsd) {
        const currency = quote.currency || String(position.priceCurrency || 'EUR').toUpperCase();
        const price = currency === 'USD' && eurUsd ? quote.price / eurUsd : quote.price;
        return Math.round(price * 10000) / 10000;
    }

    // fetchText(url) → Promise<string>. Returns { prices: {isin: eurPrice}, errors: {symbol: msg} }.
    async function refreshPrices(positions, fetchText, { concurrency = 4 } = {}) {
        const tracked = trackedPositions(positions);
        const quotes = {}, errors = {};
        const symbols = [...new Set(tracked.map(p => p.yfSymbol.trim()))];
        let next = 0;
        async function worker() {
            while (next < symbols.length) {
                const sym = symbols[next++];
                try { quotes[sym] = parseChart(await fetchText(chartUrl(sym))); }
                catch (e) { errors[sym] = (e && e.message) || String(e); }
            }
        }
        await Promise.all(Array.from({ length: Math.min(concurrency, symbols.length) }, worker));

        let eurUsd = null;
        if (Object.values(quotes).some(q => q.currency === 'USD')) {
            try { eurUsd = parseChart(await fetchText(chartUrl('EURUSD=X'))).price; }
            catch (e) { errors['EURUSD=X'] = (e && e.message) || String(e); }
        }
        const prices = {};
        tracked.forEach(p => {
            const q = quotes[p.yfSymbol.trim()];
            if (!q) return;
            if (q.currency === 'USD' && !eurUsd) { errors[p.yfSymbol] = 'No EUR/USD rate'; return; }
            prices[p.isin] = toEur(q, p, eurUsd);
        });
        return { prices, errors, total: tracked.length };
    }

    const api = { chartUrl, parseChart, trackedPositions, refreshPrices };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Prices = api;
})(typeof window !== 'undefined' ? window : globalThis);
