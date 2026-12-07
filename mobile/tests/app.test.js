// Testes da app do telemóvel. Correr com:  cd mobile && npm test
// Usam uma base de dados sintética criada a partir de webapp/db/schema.sql (sem dados reais).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const initSqlJs = require('sql.js');
const Calc = require('../app-assets/www/calc.js');
const { readDatabase, setFavorite, deleteStock, updatePrices } = require('../app-assets/www/data.js');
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
