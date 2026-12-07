// Lê o ficheiro stocktracker.db (SQLite) com o sql.js e devolve os dados no mesmo
// formato que o server.py entrega ao browser (camelCase).
(function (root) {
    'use strict';

    function rows(db, sql, params) {
        const stmt = db.prepare(sql);
        try {
            if (params) stmt.bind(params);
            const out = [];
            while (stmt.step()) out.push(stmt.getAsObject());
            return out;
        } finally {
            stmt.free();
        }
    }

    function hasTable(db, name) {
        return rows(db, "SELECT name FROM sqlite_master WHERE type='table' AND name=?", [name]).length > 0;
    }

    function readPositions(db) {
        return rows(db, 'SELECT * FROM positions').map(r => ({
            isin: r.isin, type: r.type, name: r.name, ticker: r.ticker || '',
            yfSymbol: r.yf_symbol || '', priceCurrency: r.price_currency || 'EUR',
            units: r.units, avgBuyPrice: r.avg_buy_price, currentPrice: r.current_price,
            investedAmount: r.invested_amount, annualReturn: r.annual_return,
            investmentMonths: r.investment_months, startDate: r.start_date,
            finalizado: !!r.finalizado, reinvest: !!r.reinvest,
        }));
    }

    function readStocks(db) {
        if (!hasTable(db, 'analysis_stocks')) return [];
        const hist = {};
        if (hasTable(db, 'analysis_history')) {
            rows(db, 'SELECT * FROM analysis_history ORDER BY year').forEach(h => {
                (hist[h.stock_id] = hist[h.stock_id] || []).push({
                    year: h.year, eps: h.eps, salesPerShare: h.sales_per_share,
                    freeCashFlowPerShare: h.free_cash_flow_per_share,
                });
            });
        }
        return rows(db, 'SELECT * FROM analysis_stocks').map(s => ({
            id: s.id, ticker: s.ticker || '', name: s.name || '', price: s.price, eps: s.eps,
            epsNextY: s.eps_next_y, salesPerShare: s.sales_per_share, dividendYield: s.dividend_yield,
            manualGrowth: s.manual_growth, roe: s.roe, profitMargin: s.profit_margin,
            operMargin: s.oper_margin, grossMargin: s.gross_margin,
            currentAssets: s.current_assets, currentLiabilities: s.current_liabilities,
            debtToEquity: s.debt_to_equity, interested: !!s.interested,
            fxWarning: s.fx_warning || '', history: hist[s.id] || [],
        }));
    }

    // Data dos dados: o último registo diário do histórico da carteira.
    function readDataDate(db) {
        if (!hasTable(db, 'history_snapshots')) return null;
        const r = rows(db, 'SELECT MAX(date) AS d FROM history_snapshots');
        return r.length && r[0].d ? r[0].d : null;
    }

    // Lança um Error com mensagem em português se o ficheiro não for uma BD da StockTracker.
    function readDatabase(SQL, bytes) {
        let db;
        try {
            db = new SQL.Database(bytes);
            if (!hasTable(db, 'positions')) throw new Error('not-stocktracker');
        } catch (e) {
            if (db) db.close();
            throw new Error('This file is not a StockTracker database (stocktracker.db).');
        }
        try {
            return { positions: readPositions(db), stocks: readStocks(db), dataDate: readDataDate(db) };
        } finally {
            db.close();
        }
    }

    // Alterações feitas no telemóvel: devolvem os bytes novos do ficheiro.
    // O modo WAL não grava bem dentro do sql.js, por isso passa ao modo normal antes.
    function mutate(SQL, bytes, fn) {
        const db = new SQL.Database(bytes);
        try {
            db.exec('PRAGMA journal_mode=DELETE');
            fn(db);
            return db.export();
        } finally {
            db.close();
        }
    }
    function setFavorite(SQL, bytes, stockId, favorite) {
        return mutate(SQL, bytes, db => db.run('UPDATE analysis_stocks SET interested=? WHERE id=?', [favorite ? 1 : 0, stockId]));
    }
    function deleteStock(SQL, bytes, stockId) {
        return mutate(SQL, bytes, db => {
            db.run('DELETE FROM analysis_history WHERE stock_id=?', [stockId]);
            db.run('DELETE FROM analysis_stocks WHERE id=?', [stockId]);
        });
    }

    // New prices (EUR) by ISIN, as the computer app saves them after "update prices".
    function updatePrices(SQL, bytes, pricesByIsin) {
        return mutate(SQL, bytes, db => {
            Object.keys(pricesByIsin).forEach(isin => db.run('UPDATE positions SET current_price=? WHERE isin=?', [pricesByIsin[isin], isin]));
        });
    }

    const api = { readDatabase, setFavorite, deleteStock, updatePrices };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.StockData = api;
})(typeof window !== 'undefined' ? window : globalThis);
