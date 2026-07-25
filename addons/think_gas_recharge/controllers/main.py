# -*- coding: utf-8 -*-
from datetime import datetime
from odoo import http
from odoo.http import request, content_disposition


class ThinkGasReportController(http.Controller):

    @http.route('/think_gas/report/pdf', type='http', auth='user', methods=['GET'])
    def download_pdf_report(self, card_number=None, txn_type=None,
                            start_date=None, end_date=None, **kw):

        data = request.env['think.gas.transaction'].get_pdf_report_data(
            card_number=card_number or 'all',
            txn_type=txn_type or 'all',
            start_date=start_date or '',
            end_date=end_date or '',
        )

        html = self._build_html(data, start_date, end_date)

        report_obj = request.env['ir.actions.report'].sudo()
        pdf_content = report_obj._run_wkhtmltopdf(
            [html],
            landscape=False,
            specific_paperformat_args={
                'data-report-margin-top': 8,
                'data-report-margin-bottom': 8,
            },
        )

        filename = 'THINK_Gas_Mileage+_Card_Report.pdf'
        headers = [
            ('Content-Type', 'application/pdf'),
            ('Content-Disposition', content_disposition(filename)),
            ('Content-Length', len(pdf_content)),
        ]
        return request.make_response(pdf_content, headers=headers)

    @staticmethod
    def _fmt_num(val):
        """Format number: show decimals only when non-zero (e.g. 5000.0 → 5000, 707.85 → 707.85)."""
        try:
            f = float(val)
            return '{:.2f}'.format(f).rstrip('0').rstrip('.')
        except Exception:
            return str(val)

    @staticmethod
    def _fmt_date(d):
        if not d:
            return ''
        try:
            dt = datetime.strptime(d, '%Y-%m-%d')
            return dt.strftime('%a %b %d %Y')
        except Exception:
            return d

    def _build_html(self, data, start_date, end_date):
        s = data['summary']
        txns = data['transactions']

        date_range = '{} to {}'.format(self._fmt_date(start_date), self._fmt_date(end_date))

        rows_html = ''
        for t in txns:
            qty = '{:.3f}'.format(t['quantity']) if t['quantity'] > 0 else ''
            # Strip newlines/tabs from all string fields to prevent row-break issues
            outlet = ' '.join((t['outlet_name'] or '').split())
            txn_date = ' '.join((t['transaction_date'] or '').split())
            card = ' '.join((t['card_number'] or '').split())
            vehicle = ' '.join((t['vehicle_reg'] or '').split())
            ttype = ' '.join((t['transaction_type'] or '').split())
            rows_html += (
                '<tr>'
                '<td>{}</td>'
                '<td>{}</td>'
                '<td>{}</td>'
                '<td>{}</td>'
                '<td>{}</td>'
                '<td>{}</td>'
                '<td class="num">{}</td>'
                '<td class="num">{}</td>'
                '</tr>'
            ).format(
                txn_date, outlet, card, vehicle, ttype,
                t['txn_id'], self._fmt_num(t['amount']), qty,
            )

        return '''<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    font-family: "Noto Sans", "Noto Sans Devanagari", Arial, Helvetica, sans-serif;
    font-size: 11px; color: #222; padding: 14px 28px;
  }}

  .header {{ text-align: center; margin-bottom: 16px; }}

  .brand-name {{
    display: block; font-size: 22px; font-weight: 900;
    color: #F15A24; letter-spacing: 1.5px; margin-top: 6px;
  }}
  .tagline {{
    display: block;
    font-family: "Noto Sans Devanagari", "Noto Sans", sans-serif;
    font-size: 12px; color: #F15A24; font-style: italic; margin-top: 2px;
  }}
  .report-title {{ font-size: 15px; font-weight: bold; margin: 10px 0 3px; color: #111; }}
  .date-range {{ font-size: 12px; color: #555; margin-bottom: 16px; }}

  /* Summary table */
  .summary-table {{ width: 100%; border-collapse: collapse; margin-bottom: 18px; }}
  .summary-table thead th {{
    background-color: #3a6858; color: #fff;
    padding: 8px 10px; font-size: 11px; font-weight: bold;
    border: 1px solid #2d5448; text-align: center;
  }}
  .summary-table tbody td {{
    padding: 8px 10px; text-align: center;
    border: 1px solid #ccc; font-size: 12px;
  }}

  /* Transaction table */
  .txn-table {{ width: 100%; border-collapse: collapse; margin-bottom: 20px; }}
  .txn-table thead th {{
    background-color: #3a6858; color: #fff;
    padding: 8px 10px; font-size: 11px; font-weight: bold;
    border: 1px solid #2d5448; white-space: nowrap; text-align: left;
  }}
  .txn-table tbody td {{
    padding: 6px 10px; border-bottom: 1px solid #e8e8e8;
    font-size: 11px; vertical-align: middle; white-space: nowrap;
  }}
  .txn-table tbody tr:nth-child(even) td {{ background: #f9f9f9; }}
  .num {{ text-align: right; }}

  .footer {{
    text-align: center; font-size: 10px; color: #777;
    margin-top: 20px; padding-top: 8px; border-top: 1px solid #eee;
  }}
</style>
</head>
<body>
  <div class="header">
    <!-- Think Gas logo: circle with curved arc at top + speedometer inside -->
    <svg width="66" height="76" viewBox="0 0 66 76" xmlns="http://www.w3.org/2000/svg">
      <!-- Curved arc protruding from top of circle -->
      <path d="M22 20 Q33 4 44 20" fill="#F15A24"/>
      <!-- Main orange filled circle -->
      <circle cx="33" cy="44" r="28" fill="#F15A24"/>
      <!-- White gauge arc inside -->
      <path d="M16 44 A17 17 0 0 1 50 44" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <!-- White needle pointing upper-right -->
      <line x1="33" y1="44" x2="46" y2="32" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
      <!-- White center dot -->
      <circle cx="33" cy="44" r="3" fill="#fff"/>
    </svg>
    <span class="brand-name">THINK GAS</span>
    <span class="tagline">&#2326;&#2369;&#2354; &#2325;&#2375; &#2360;&#2366;&#2305;&#2360; &#2354;&#2379;</span>
    <div class="report-title">THINK Gas Mileage+ Card Report</div>
    <div class="date-range">{date_range}</div>
  </div>

  <table class="summary-table">
    <thead>
      <tr>
        <th>Card Sale Amt</th>
        <th>CCMS Sale Amt</th>
        <th>Bank Pg Load</th>
        <th>NEFT/RTGS Load</th>
        <th>Card Balance</th>
        <th>CCMS Balance</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>{card_sale}</td>
        <td>{ccms_sale}</td>
        <td>{bank_pg}</td>
        <td>{neft}</td>
        <td>{card_bal}</td>
        <td>{ccms_bal}</td>
      </tr>
    </tbody>
  </table>

  <table class="txn-table">
    <thead>
      <tr>
        <th>Txn Date</th>
        <th>Outlet Name</th>
        <th>Card Number</th>
        <th>Vehicle No.</th>
        <th>Txn Type</th>
        <th>Txn Id</th>
        <th>Amount</th>
        <th>Quantity</th>
      </tr>
    </thead>
    <tbody>{rows}</tbody>
  </table>

  <div class="footer">This is the system Generated report for Accounting purpose only</div>
</body>
</html>'''.format(
            date_range=date_range,
            card_sale=self._fmt_num(s['card_sale_amt']),
            ccms_sale=self._fmt_num(s['ccms_sale_amt']),
            bank_pg=self._fmt_num(s['bank_pg_load']),
            neft=self._fmt_num(s['neft_rtgs_load']),
            card_bal=self._fmt_num(s['card_balance']),
            ccms_bal=self._fmt_num(s['ccms_balance']),
            rows=rows_html,
        )
