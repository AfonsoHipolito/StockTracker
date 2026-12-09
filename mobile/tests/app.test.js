// Testes da app do telemóvel. Correr com:  cd mobile && npm test
// Usam uma base de dados sintética criada a partir de webapp/db/schema.sql (sem dados reais).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const initSqlJs = require('sql.js');
const Calc = require('../app-assets/www/calc.js');
const { readDatabase, setFavorite, deleteStock, updatePrices, saveStock } = require('../app-assets/www/data.js');
const Prices = require('../app-assets/www/prices.js');

const SCHEMA = fs.readFileSync(path.join(__dirname, '../../webapp/db/schema.sql'), 'utf8');

async function sampleDbBytes() {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.exec(SCHEMA);
    db.exec(`
        INSERT INTO positions (isin,type,name,ticker,units,avg_buy_price,current_price,yf_symbol,price_currency) VALUES
          ('IE00BK5BQT80','etf','FTSE All-World (Acc)','VWCE',10,150,170,'VWCE.DE','EUR'),
          ('IE0003Z9E2Y3','etf','Global X Copper Miners','4COP',20,50,40,'4COP.DE','EUR'),
          ('US02079K3059','stock','Alphabet','GOOGL',2,250,300,'GOOGL','USD');
        INSERT INTO positions (isin,type,name,ticker,invested_amount,annual_return,start_date,finalizado) VALUES
          ('wecity-1','realestate','WeCity','WECITY',500,11.5,'2026-01-31',0);
        INSERT INTO history_snapshots (date) VALUES ('2026-12-03'),('2026-12-04');
        INSERT INTO analysis_stocks (id,ticker,name,price,eps,eps_next_y,sales_per_share,dividend_yield,
            oper_margin,current_assets,current_liabilities,debt_to_equity,interested,fx_warning)
          VALUES ('pltr','PLTR','Palantir Technologies Inc.',167.6828,1.4022,2.3673,2.8053,0,
            45.64,7710415634.56,1084473489.32,0.0199,1,'Dados originais em USD');
        INSERT INTO analysis_history (stock_id,year,eps,sales_per_share,free_cash_flow_per_share) VALUES
          ('pltr',2022,-0.1642,0.8375,0.0807),('pltr',2023,0.088,0.9328,0.2922),
          ('pltr',2024,0.1823,1.1301,0.4501),('pltr',2025,0.6269,1.7264,0.8103);
        INSERT INTO analysis_stocks (id,ticker,name,price,eps,interested) VALUES ('x','XYZ','Sem dados',10,NULL,0);
    `);
    const bytes = db.export();
    db.close();
    return { SQL, bytes };
}

test('lê posições, análises e a data dos dados', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const data = readDatabase(SQL, bytes);
    assert.strictEqual(data.positions.length, 4);
    assert.strictEqual(data.dataDate, '2026-12-04');
    const pltr = data.stocks.find(s => s.id === 'pltr');
    assert.strictEqual(pltr.interested, true);
    assert.strictEqual(pltr.history.length, 4);
    assert.strictEqual(pltr.history[3].freeCashFlowPerShare, 0.8103);
});

test('recusa um ficheiro que não é da StockTracker', async () => {
    const SQL = await initSqlJs();
    const other = new SQL.Database(); other.exec('CREATE TABLE x (a)');
    const bytes = other.export(); other.close();
    assert.throws(() => readDatabase(SQL, bytes), /not a StockTracker database/);
    assert.throws(() => readDatabase(SQL, new Uint8Array([1, 2, 3])), /not a StockTracker database/);
});

test('valores da carteira iguais à app do computador', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const ps = readDatabase(SQL, bytes).positions.map(p => Calc.computePosition(p, new Date('2026-12-04')));
    const vwce = ps.find(p => p.ticker === 'VWCE');
    assert.strictEqual(vwce.total, 1700);
    assert.strictEqual(vwce.pnl, 200);
    assert.ok(Math.abs(vwce.pnlPct - 13.3333) < 1e-3);
    const wecity = ps.find(p => p.ticker === 'WECITY');
    assert.deepStrictEqual([wecity.total, wecity.pnl], [500, 0]); // pendente: conta o investido
    const groups = Calc.groupByType(ps);
    assert.deepStrictEqual(groups.map(g => g.type), ['etf', 'stock', 'realestate']);
    assert.strictEqual(groups[0].items[0].ticker, 'VWCE');
    const sum = Calc.summarize(ps);
    assert.strictEqual(sum.total, 1700 + 800 + 600 + 500);
    const slices = Calc.chartSlices(groups);
    assert.ok(Math.abs(slices.reduce((s, x) => s + x.pct, 0) - 100) < 1e-9);
});

test('carteira vazia não dá erro', () => {
    assert.deepStrictEqual(Calc.groupByType([]), []);
    assert.deepStrictEqual(Calc.chartSlices([]), []);
    assert.strictEqual(Calc.summarize([]).pnlPct, 0);
});

test('rácios e saúde financeira da PLTR', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const pltr = readDatabase(SQL, bytes).stocks.find(s => s.id === 'pltr');
    const r = Object.fromEntries(Calc.ratios(pltr).map(x => [x.key, x]));
    assert.ok(Math.abs(r.pe.value - 119.586) < 0.01);
    assert.strictEqual(r.pe.verdict, 'bad');
    assert.ok(Math.abs(r.peg.value - 0.7166) < 0.001);
    assert.strictEqual(r.peg.verdict, 'good');
    const score = Calc.healthScore(pltr);
    assert.deepStrictEqual(score, { good: 6, total: 6 });
});

test('ação sem dados não rebenta', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const x = readDatabase(SQL, bytes).stocks.find(s => s.id === 'x');
    assert.ok(Calc.ratios(x).every(r => r.verdict === null));
    assert.deepStrictEqual(Calc.healthScore(x), { good: 0, total: 0 });
});

test('formatação', () => {
    assert.strictEqual(Calc.fmtUnits(1.4269960000000002), '1.426996');
    assert.strictEqual(Calc.fmtUnits(200), '200');
    assert.strictEqual(Calc.fmtEur(12402.05), '€12,402.05');
    assert.strictEqual(Calc.fmtEurSigned(-779.87), '−€779.87');
    assert.strictEqual(Calc.fmtEurSigned(-0.0004), '+€0.00');
    assert.strictEqual(Calc.fmtPctSigned(5.0234), '+5.02%');
    assert.strictEqual(Calc.fmtValue('multiple', 119.586), '119.6×');
    assert.strictEqual(Calc.fmtValue('plain', 0.7166), '0.72');
    assert.strictEqual(Calc.fmtValue('growth', 27.31), '+27.3%/yr');
});

test('o gráfico acompanha o que está aberto ou filtrado', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const ps = readDatabase(SQL, bytes).positions.map(p => Calc.computePosition(p, new Date('2026-12-04')));
    const groups = Calc.groupByType(ps);
    const all = Calc.chartView(groups, { tab: 'ativos', openTypes: [] });
    assert.strictEqual(all.title, 'Total value');
    assert.strictEqual(all.slices.length, 3);
    assert.strictEqual(all.sum.total, 3600);
    const etf = Calc.chartView(groups, { tab: 'ativos', openTypes: ['etf'] });
    assert.strictEqual(etf.title, 'ETFs');
    assert.deepStrictEqual(etf.slices.map(s => s.label), ['VWCE', '4COP']);
    assert.strictEqual(etf.sum.total, 2500);
    const two = Calc.chartView(groups, { tab: 'ativos', openTypes: ['etf', 'stock'] });
    assert.strictEqual(two.title, '2 categories');
    assert.strictEqual(two.sum.total, 3100);
    const filt = Calc.chartView(groups, { tab: 'posicoes', typeFilter: 'stock', openTypes: ['etf'] });
    assert.deepStrictEqual([filt.title, filt.sum.total], ['Stocks', 600]);
    const nofilt = Calc.chartView(groups, { tab: 'posicoes', openTypes: ['etf'] });
    assert.strictEqual(nofilt.title, 'Total value');
});

test('favoritar, tirar das favoritas e apagar uma análise', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    let b = setFavorite(SQL, bytes, 'pltr', false);
    assert.strictEqual(readDatabase(SQL, b).stocks.find(s => s.id === 'pltr').interested, false);
    b = setFavorite(SQL, b, 'x', true);
    assert.strictEqual(readDatabase(SQL, b).stocks.find(s => s.id === 'x').interested, true);
    b = deleteStock(SQL, b, 'pltr');
    const data = readDatabase(SQL, b);
    assert.deepStrictEqual(data.stocks.map(s => s.id), ['x']);
    assert.strictEqual(data.positions.length, 4); // a carteira não muda
    const db = new SQL.Database(b);
    assert.strictEqual(db.exec("SELECT COUNT(*) FROM analysis_history WHERE stock_id='pltr'")[0].values[0][0], 0);
    db.close();
});

const chart = (price, currency) => JSON.stringify({ chart: { result: [{ meta: { currency, regularMarketPrice: price } }], error: null } });

test('atualiza os preços como o computador (USD → EUR)', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const positions = readDatabase(SQL, bytes).positions;
    const answers = {
        'VWCE.DE': chart(171.5, 'EUR'),
        '4COP.DE': JSON.stringify({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }),
        'GOOGL': chart(320, 'USD'),
        'EURUSD=X': chart(1.08, 'USD'),
    };
    const fetchText = async url => answers[decodeURIComponent(url.split('/chart/')[1].split('?')[0])];
    const res = await Prices.refreshPrices(positions, fetchText);
    assert.strictEqual(res.total, 3); // o WeCity (realestate) fica de fora
    assert.deepStrictEqual(res.prices, { IE00BK5BQT80: 171.5, US02079K3059: 296.2963 });
    assert.match(res.errors['4COP.DE'], /delisted/);
    const after = readDatabase(SQL, updatePrices(SQL, bytes, res.prices)).positions;
    assert.strictEqual(after.find(p => p.ticker === 'GOOGL').currentPrice, 296.2963);
    assert.strictEqual(after.find(p => p.ticker === '4COP').currentPrice, 40); // sem preço novo: fica o antigo
});

test('sem internet: erros em vez de preços, nada muda', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const res = await Prices.refreshPrices(readDatabase(SQL, bytes).positions, async () => { throw new Error('Unable to resolve host'); });
    assert.deepStrictEqual(res.prices, {});
    assert.strictEqual(Object.keys(res.errors).length, 3);
});

const Fund = require('../app-assets/www/fundamentals.js');
// Respostas do Yahoo (formato real, valores da PLTR em USD)
const ts = series => JSON.stringify({ timeseries: { result: Object.entries(series).map(([type, vals]) => ({ meta: { type: [type] }, [type]: vals.map(([d, v]) => ({ asOfDate: d, reportedValue: { raw: v } })) })) } });
const PLTR_TS = ts({
    annualTotalRevenue: [['2023-12-31', 2225012000], ['2024-12-31', 2865507000], ['2025-12-31', 4475446000]],
    annualNetIncomeCommonStockholders: [['2023-12-31', 209825000], ['2024-12-31', 462190000], ['2025-12-31', 1625033000]],
    annualFreeCashFlow: [['2023-12-31', 697069000], ['2024-12-31', 1141231000], ['2025-12-31', 2100591000]],
    annualOrdinarySharesNumber: [['2023-12-31', 2210000000], ['2024-12-31', 2340000000], ['2025-12-31', 2370000000]],
    annualCurrentAssets: [['2025-12-31', 8358174000]], annualCurrentLiabilities: [['2025-12-31', 1175000000]],
    quarterlyOrdinarySharesNumber: [['2026-09-30', 2380000000]], quarterlyStockholdersEquity: [['2026-09-30', 6000000000]],
    quarterlyTotalDebt: [['2026-09-30', 120000000]],
    trailingTotalRevenue: [['2026-09-30', 6600000000]], trailingNetIncomeCommonStockholders: [['2026-09-30', 3300000000]],
    trailingOperatingIncome: [['2026-09-30', 3000000000]], trailingGrossProfit: [['2026-09-30', 5600000000]],
});
const PLTR_CHART = JSON.stringify({ chart: { result: [{ meta: { symbol: 'PLTR', currency: 'USD', regularMarketPrice: 180, longName: 'Palantir Technologies Inc.' } }], error: null } });
const FX = JSON.stringify({ chart: { result: [{ meta: { symbol: 'USDEUR=X', currency: 'EUR', regularMarketPrice: 0.9 } }], error: null } });
const PLTR_SUMMARY = JSON.stringify({ quoteSummary: { result: [{
    price: { symbol: 'PLTR', longName: 'Palantir Technologies Inc.', currency: 'USD', regularMarketPrice: { raw: 180 } },
    summaryDetail: { dividendYield: {} },
    defaultKeyStatistics: { trailingEps: { raw: 1.52 }, forwardEps: { raw: 2.6 } },
    financialData: { currentPrice: { raw: 180 }, revenuePerShare: { raw: 3.04 }, returnOnEquity: { raw: 0.4091 }, profitMargins: { raw: 0.5034 },
        operatingMargins: { raw: 0.4564 }, grossMargins: { raw: 0.8474 }, debtToEquity: { raw: 1.99 } },
}], error: null } });

function yahoo(answers) {
    return async url => {
        for (const [part, body] of Object.entries(answers)) if (url.includes(part)) { if (body instanceof Error) throw body; return body; }
        throw new Error('sem resposta para ' + url);
    };
}

test('analisar ação nova: valores como o PC (quoteSummary), em EUR', async () => {
    const st = await Fund.fetchFundamentals('pltr', yahoo({ '/chart/PLTR': PLTR_CHART, 'USDEUR': FX, 'timeseries': PLTR_TS, 'quoteSummary': PLTR_SUMMARY }), { now: Date.UTC(2026, 11, 7) });
    assert.strictEqual(st.source, 'summary');
    assert.deepStrictEqual([st.ticker, st.name, st.sourceCurrency], ['PLTR', 'Palantir Technologies Inc.', 'USD']);
    assert.strictEqual(st.price, 162);          // 180 × 0.9
    assert.strictEqual(st.eps, 1.368);           // 1.52 × 0.9
    assert.strictEqual(st.epsNextY, 2.34);
    assert.strictEqual(st.roe, 40.91);
    assert.strictEqual(st.debtToEquity, 0.0199); // 1.99 % → rácio
    assert.strictEqual(st.dividendYield, 0);
    assert.strictEqual(st.currentAssets, round4(8358174000 * 0.9));
    assert.match(st.fxWarning, /USD, converted to EUR at 0\.900000/);
    assert.deepStrictEqual(st.history.map(h => h.year), [2023, 2024, 2025]);
    assert.ok(Math.abs(st.history[2].eps - 1625033000 / 2370000000 * 0.9) < 1e-4);
});
function round4(v) { return Math.round(v * 1e4) / 1e4; }

test('analisar ação nova sem sessão do Yahoo: calcula a partir das demonstrações', async () => {
    const st = await Fund.fetchFundamentals('PLTR', yahoo({ '/chart/PLTR': PLTR_CHART, 'USDEUR': FX, 'timeseries': PLTR_TS, 'quoteSummary': new Error('Invalid Crumb') }));
    assert.strictEqual(st.source, 'statements');
    assert.ok(Math.abs(st.eps - 3300000000 / 2380000000 * 0.9) < 1e-4);
    assert.strictEqual(st.epsNextY, null);
    assert.strictEqual(st.roe, 55);
    assert.strictEqual(st.operMargin, 45.45);
    assert.strictEqual(st.debtToEquity, 0.02);
});

test('ticker inexistente dá erro', async () => {
    const bad = JSON.stringify({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } });
    await assert.rejects(Fund.fetchFundamentals('XXXX', yahoo({ '/chart/': bad, 'timeseries': '{}', 'quoteSummary': '{}' })), /delisted/);
});

test('pesquisa só devolve ações', () => {
    const r = Fund.parseSearch({ quotes: [{ symbol: 'PLTR', quoteType: 'EQUITY', longname: 'Palantir', exchDisp: 'NASDAQ' }, { symbol: 'PLTR240119C', quoteType: 'OPTION' }] });
    assert.deepStrictEqual(r, [{ symbol: 'PLTR', name: 'Palantir', exchange: 'NASDAQ' }]);
});

test('gravar análise nova e atualizar mantém favorita', async () => {
    const { SQL, bytes } = await sampleDbBytes();
    const st = await Fund.fetchFundamentals('PLTR', yahoo({ '/chart/PLTR': PLTR_CHART, 'USDEUR': FX, 'timeseries': PLTR_TS, 'quoteSummary': PLTR_SUMMARY }));
    const added = saveStock(SQL, bytes, st, { now: new Date('2026-12-07T00:30:00Z') });
    let s = readDatabase(SQL, added.bytes).stocks.find(x => x.id === added.id);
    assert.deepStrictEqual([s.ticker, s.price, s.interested, s.history.length], ['PLTR', 162, false, 3]);
    assert.ok(Calc.healthScore(s).total >= 5);
    let b = setFavorite(SQL, added.bytes, added.id, true);
    const refreshed = saveStock(SQL, b, Object.assign({}, st, { price: 170 }), { id: added.id });
    s = readDatabase(SQL, refreshed.bytes).stocks.find(x => x.id === added.id);
    assert.deepStrictEqual([s.price, s.interested], [170, true]);
});

test('histórico: Revenue/share usa Operating Revenue quando falta Total Revenue (GOOGL, WDC)', () => {
    const t = JSON.parse(ts({
        annualOperatingRevenue: [['2022-12-31', 282836000000], ['2025-12-31', 402836000000]],
        annualDilutedEPS: [['2022-12-31', 4.56], ['2025-12-31', 8.04]],
        annualDilutedAverageShares: [['2022-12-31', 13159000000], ['2025-12-31', 12447000000]],
    }));
    const rows = Fund.historyFrom(Fund.parseTimeseries(t), 1);
    assert.strictEqual(rows.length, 2);
    assert.ok(Math.abs(rows[0].salesPerShare - 282836000000 / 13159000000) < 1e-3);
    assert.ok(Math.abs(rows[1].salesPerShare - 402836000000 / 12447000000) < 1e-3);
});
