"""Testes ao histórico anual da aba Análise (Handler._yf_fetch_history).

Desde finais de 2026 o Yahoo Finance deixou de devolver as séries anuais de EPS
(Diluted/Basic EPS) e de número médio de ações (Diluted/Basic Average Shares).
O histórico tem de continuar a sair a partir do resultado líquido e do número
de ações do balanço.

Correr com:  python3 -m unittest discover -s webapp/tests
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

import pandas as pd

os.environ.setdefault('STOCKTRACKER_DB', os.path.join(tempfile.mkdtemp(), 'test.db'))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server  # noqa: E402

NaN = float('nan')
YEARS = [pd.Timestamp(f'{y}-12-31') for y in (2025, 2024, 2023, 2022, 2021)]


class FakeTicker:
    """Imita yf.Ticker com as tabelas como o Yahoo as devolve hoje (PLTR, valores reais)."""

    def __init__(self, income, cashflow, balance):
        self.income_stmt = pd.DataFrame(income, index=YEARS).T
        self.cashflow = pd.DataFrame(cashflow, index=YEARS).T
        self.balance_sheet = pd.DataFrame(balance, index=YEARS).T


def pltr_now():
    return FakeTicker(
        income={
            'Total Revenue': [4475446000, 2865507000, 2225012000, 1905871000, NaN],
            'Diluted NI Availto Com Stockholders': [1625033000, 462190000, 209825000, -373705000, NaN],
            'Net Income Common Stockholders': [1625033000, 462190000, 209825000, -373705000, NaN],
            'Tax Rate For Calcs': [0.21, 0.21, 0.21, 0.21, 0.21],  # o Yahoo mantém algumas linhas no ano mais antigo
        },
        cashflow={'Free Cash Flow': [2100591000, 1141231000, 697069000, 183710000, NaN]},
        balance={'Ordinary Shares Number': [2370000000, 2340000000, 2210000000, 2090000000, NaN]},
    )


def run(ticker):
    return server.Handler._yf_fetch_history(None, ticker, 1.0)


class HistoryWithoutEpsSeries(unittest.TestCase):
    def test_per_share_values_come_from_net_income_and_shares(self):
        rows = {r['year']: r for r in run(pltr_now())}
        r2025 = rows[2025]
        self.assertAlmostEqual(r2025['eps'], 1625033000 / 2370000000, places=4)
        self.assertAlmostEqual(r2025['salesPerShare'], 4475446000 / 2370000000, places=4)
        self.assertAlmostEqual(r2025['freeCashFlowPerShare'], 2100591000 / 2370000000, places=4)

    def test_years_without_any_data_are_left_out(self):
        years = [r['year'] for r in run(pltr_now())]
        self.assertEqual(years, [2022, 2023, 2024, 2025])


class HistoryWithEpsSeries(unittest.TestCase):
    def test_reported_diluted_eps_and_average_shares_still_win(self):
        t = pltr_now()
        t.income_stmt.loc['Diluted EPS'] = [0.63, 0.19, 0.09, -0.18, NaN]
        t.income_stmt.loc['Diluted Average Shares'] = [2580000000, 2460000000, 2330000000, 2060000000, NaN]
        r2025 = {r['year']: r for r in run(t)}[2025]
        self.assertAlmostEqual(r2025['eps'], 0.63, places=4)
        self.assertAlmostEqual(r2025['salesPerShare'], 4475446000 / 2580000000, places=4)


if __name__ == '__main__':
    unittest.main()


class HistoryWithoutTotalRevenue(unittest.TestCase):
    """GOOGL e WDC: o Yahoo devolve a série Total Revenue vazia e só traz Operating Revenue."""

    def test_sales_per_share_falls_back_to_operating_revenue(self):
        t = FakeTicker(
            income={
                'Operating Revenue': [402836000000, 350018000000, 307394000000, 282836000000, NaN],
                'Diluted EPS': [8.04, 8.04, 5.80, 4.56, NaN],
                'Diluted Average Shares': [12447000000, 12447000000, 12722000000, 13159000000, NaN],
            },
            cashflow={'Free Cash Flow': [NaN] * 5},
            balance={'Ordinary Shares Number': [NaN] * 5},
        )
        rows = {r['year']: r for r in run(t)}
        self.assertAlmostEqual(rows[2022]['salesPerShare'], 282836000000 / 13159000000, places=4)
        self.assertAlmostEqual(rows[2025]['salesPerShare'], 402836000000 / 12447000000, places=4)
