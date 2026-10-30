# -*- coding: utf-8 -*-
import logging
import json
from datetime import datetime, timedelta, date

import requests

from odoo import api, fields, models, _
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

THINKGAS_AUTH_URL = 'https://cardsapi.think-gas.com/ThinkGasAuthorizationAPI/oauth2/token'
THINKGAS_TXN_URL = 'https://cardsapi.think-gas.com/ThinkGasAPI/api/CustomerReportManagement/CustomerTransactionDetails'
THINKGAS_CLIENT_ID = '099153c2625149bc8ecb3e85e03f00221'


class ThinkGasTransaction(models.Model):
    _name = 'think.gas.transaction'
    _description = 'Think Gas Transaction'
    _order = 'transaction_date desc, transaction_id desc'
    _rec_name = 'display_name'

    # ── Identifiers ───────────────────────────────────────────────────────────
    transaction_id = fields.Integer(
        string='Think Gas Txn ID',
        readonly=True,
        index=True,
        copy=False,
    )
    display_name = fields.Char(compute='_compute_display_name', store=True)

    # ── Card / vehicle ────────────────────────────────────────────────────────
    card_number = fields.Char(string='Card Number', readonly=True, index=True)
    card_id = fields.Many2one(
        'think.gas.card',
        string='Card',
        compute='_compute_card_id',
        store=True,
    )
    customer_code = fields.Char(string='Member Code', readonly=True)
    vehicle_reg = fields.Char(string='Vehicle Reg', readonly=True)

    # ── Transaction details ───────────────────────────────────────────────────
    transaction_date = fields.Datetime(string='Date & Time', readonly=True, index=True)
    transaction_type = fields.Char(string='Type', readonly=True)
    amount = fields.Float(string='Amount (₹)', digits=(10, 2), readonly=True)
    balance = fields.Float(string='Card Balance (₹)', digits=(10, 2), readonly=True)
    outlet_name = fields.Char(string='Outlet / Station', readonly=True)
    location = fields.Char(string='Location', readonly=True)
    cng_qty_kg = fields.Float(string='CNG Qty (Kg)', digits=(10, 3), readonly=True)

    # ── Computed helpers ──────────────────────────────────────────────────────
    is_sale = fields.Boolean(compute='_compute_flags', store=True)
    is_load = fields.Boolean(compute='_compute_flags', store=True)

    _sql_constraints = [
        ('transaction_id_unique', 'UNIQUE(transaction_id)',
         'A transaction with this Think Gas Transaction ID already exists.'),
    ]

    @api.depends('transaction_id', 'transaction_date', 'transaction_type', 'amount')
    def _compute_display_name(self):
        for rec in self:
            date_str = rec.transaction_date.strftime('%d-%m-%Y') if rec.transaction_date else ''
            rec.display_name = '%s | %s | ₹%.2f' % (
                date_str, rec.transaction_type or '', rec.amount)

    @api.depends('card_number')
    def _compute_card_id(self):
        Card = self.env['think.gas.card']
        for rec in self:
            if rec.card_number:
                rec.card_id = Card.search([('card_number', '=', rec.card_number)], limit=1)
            else:
                rec.card_id = False

    @api.depends('transaction_type')
    def _compute_flags(self):
        sale_types = {'CCMS Sale', 'CCMS SALE'}
        load_types = {'NEFT/RTGS', 'UPI Payment', 'Credit/Debit', 'QR Code', 'Bank PG'}
        for rec in self:
            t = rec.transaction_type or ''
            rec.is_sale = t in sale_types or 'Sale' in t
            rec.is_load = t in load_types or any(k in t for k in ('NEFT', 'UPI', 'Credit', 'QR', 'Bank'))

    # ── Sync API ──────────────────────────────────────────────────────────────

    @api.model
    def _get_token(self):
        ICP = self.env['ir.config_parameter'].sudo()
        username = ICP.get_param('think_gas.portal_username', '')
        password = ICP.get_param('think_gas.portal_password', '')
        if not username or not password:
            raise UserError(_('Think Gas portal credentials not set in Settings.'))
        payload = (
            'grant_type=password'
            '&username=' + requests.utils.quote(username) +
            '&password=' + requests.utils.quote(password) +
            '&client_id=' + THINKGAS_CLIENT_ID
        )
        try:
            resp = requests.post(
                THINKGAS_AUTH_URL, data=payload,
                headers={'Content-Type': 'application/x-www-form-urlencoded'},
                timeout=15,
            )
            return resp.json()['access_token']
        except Exception as e:
            raise UserError(_('Think Gas login failed: %s') % str(e))

    @api.model
    def _fetch_txns_for_range(self, token, start_date, end_date):
        """Fetch all transactions for a date range. Returns list of raw dicts."""
        payload = {
            'StartDate': start_date.strftime('%Y-%m-%dT00:00:00.000Z'),
            'EndDate': end_date.strftime('%Y-%m-%dT23:59:59.000Z'),
            'CustomerCode': 0,
            'CardNumber': '0',
            'TxnType': 0,
            'VehicleNo': '',
            'TerminalNumber': '0',
            'OutletId': '0',
            'OutletName': '',
            'filterModel': {},
        }
        try:
            resp = requests.post(
                THINKGAS_TXN_URL,
                data=json.dumps(payload),
                headers={
                    'Authorization': 'Bearer ' + token,
                    'Content-Type': 'application/json',
                },
                timeout=20,
            )
            data = resp.json()
        except Exception as e:
            _logger.warning('Think Gas txn fetch error for %s–%s: %s', start_date, end_date, e)
            return []
        return data.get('TxnHistory', [])

    @api.model
    def _parse_txn_date(self, date_str):
        """Parse Think Gas date string '25-06-2026 09:52:13 PM' → datetime."""
        if not date_str:
            return False
        for fmt in (
            '%d-%m-%Y %I:%M:%S %p', '%d-%m-%Y %H:%M:%S', '%d-%m-%Y',
            '%d/%m/%Y %I:%M:%S %p', '%d/%m/%Y %H:%M:%S', '%d/%m/%Y',
        ):
            try:
                return datetime.strptime(date_str.strip(), fmt)
            except ValueError:
                continue
        return False

    @api.model
    def get_dashboard_data(self):
        today = date.today()
        month_start = today.replace(day=1)

        cr = self.env.cr
        ICP = self.env['ir.config_parameter'].sudo()
        ccms_balance = float(ICP.get_param('think_gas.ccms_balance', '0') or 0)

        # Today
        cr.execute("""
            SELECT
                COALESCE(SUM(CASE WHEN is_sale THEN amount ELSE 0 END), 0) AS today_sale,
                COALESCE(SUM(CASE WHEN is_load THEN amount ELSE 0 END), 0) AS today_load
            FROM think_gas_transaction
            WHERE DATE(transaction_date) = %s
        """, (today,))
        row = cr.fetchone()
        today_sale, today_load = row[0], row[1]

        # This month
        cr.execute("""
            SELECT
                COALESCE(SUM(CASE WHEN is_sale THEN amount ELSE 0 END), 0) AS month_sale,
                COALESCE(SUM(CASE WHEN is_load THEN amount ELSE 0 END), 0) AS month_load
            FROM think_gas_transaction
            WHERE transaction_date >= %s
        """, (month_start,))
        row = cr.fetchone()
        month_sale, month_load = row[0], row[1]

        # All time
        cr.execute("""
            SELECT
                COALESCE(SUM(CASE WHEN is_sale THEN amount ELSE 0 END), 0) AS till_sale,
                COALESCE(SUM(CASE WHEN is_load THEN amount ELSE 0 END), 0) AS till_load
            FROM think_gas_transaction
        """)
        row = cr.fetchone()
        till_sale, till_load = row[0], row[1]

        # Last 6 months chart data + previous month for % change
        cr.execute("""
            SELECT
                TO_CHAR(DATE_TRUNC('month', transaction_date), 'Mon YYYY') AS month_label,
                DATE_TRUNC('month', transaction_date) AS month_date,
                COUNT(*) AS txn_count,
                COALESCE(SUM(CASE WHEN is_sale THEN amount ELSE 0 END), 0) AS sales_vol,
                COUNT(DISTINCT CASE WHEN card_number IS NOT NULL THEN card_number END) AS active_cards,
                COALESCE(SUM(CASE WHEN is_load THEN amount ELSE 0 END), 0) AS monthly_load
            FROM think_gas_transaction
            WHERE transaction_date >= %s
            GROUP BY DATE_TRUNC('month', transaction_date)
            ORDER BY month_date ASC
        """, (today.replace(day=1) - timedelta(days=180),))
        chart_rows = cr.fetchall()
        chart_labels = [r[0] for r in chart_rows]
        chart_txn_count = [int(r[2]) for r in chart_rows]
        chart_sales_vol = [float(r[3]) for r in chart_rows]
        chart_active_cards = [int(r[4]) for r in chart_rows]
        chart_monthly_load = [float(r[5]) for r in chart_rows]

        def pct_change(vals):
            if len(vals) < 2 or vals[-2] == 0:
                return '0%'
            pct = ((vals[-1] - vals[-2]) / vals[-2]) * 100
            return ('+' if pct >= 0 else '') + str(round(pct, 2)) + '%'

        # Recent transactions (last 20) with computed running balance
        cr.execute("""
            SELECT card_number, vehicle_reg, transaction_type, outlet_name,
                   cng_qty_kg, amount, transaction_date, is_sale, is_load
            FROM think_gas_transaction
            ORDER BY transaction_date DESC
            LIMIT 20
        """)
        raw_rows = cr.fetchall()

        # Compute running balance backwards from current CCMS balance
        running_balance = float(ICP.get_param('think_gas.ccms_balance', '0') or 0)
        transactions = []
        for r in raw_rows:
            is_sale = r[7]
            is_load = r[8]
            transactions.append({
                'card_number': r[0] or '1050000000021684',
                'vehicle_reg': r[1] or '—',
                'transaction_type': r[2] or '—',
                'outlet_name': (r[3] or '—').strip(),
                'cng_qty_kg': round(r[4] or 0, 3),
                'amount': round(r[5] or 0, 2),
                'transaction_date': r[6].strftime('%d-%m-%Y %I:%M:%S %p') if r[6] else '—',
                'balance': round(running_balance, 2),
                'status': 'Success',
            })
            # Work backwards: if this was a sale, add it back; if load, subtract
            if is_sale:
                running_balance += r[5] or 0
            elif is_load:
                running_balance -= r[5] or 0

        # Cards list for Select Card dropdown
        cr.execute("SELECT DISTINCT card_number FROM think_gas_transaction WHERE card_number IS NOT NULL ORDER BY card_number")
        cards_list = [row[0] for row in cr.fetchall()]

        # Measure Analysis — outlet breakdown
        cr.execute("""
            SELECT outlet_name, COUNT(*) AS txn_count,
                   COALESCE(SUM(amount), 0) AS total_amount
            FROM think_gas_transaction
            WHERE outlet_name IS NOT NULL AND outlet_name != ''
            GROUP BY outlet_name
            ORDER BY txn_count DESC
        """)
        outlet_rows = cr.fetchall()
        measure_labels = [r[0] for r in outlet_rows]
        measure_txn_counts = [int(r[1]) for r in outlet_rows]
        measure_amounts = [float(r[2]) for r in outlet_rows]

        # Sales Comparison — last month vs this month by week (W1-W4)
        last_month_start = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
        this_month_start = today.replace(day=1)
        if today.month == 12:
            next_month_start = date(today.year + 1, 1, 1)
        else:
            next_month_start = date(today.year, today.month + 1, 1)

        def get_weekly_sales(start, end):
            cr.execute("""
                SELECT
                    CASE
                        WHEN EXTRACT(DAY FROM transaction_date) <= 7 THEN 'W1'
                        WHEN EXTRACT(DAY FROM transaction_date) <= 14 THEN 'W2'
                        WHEN EXTRACT(DAY FROM transaction_date) <= 21 THEN 'W3'
                        ELSE 'W4'
                    END AS wk,
                    COALESCE(SUM(amount), 0) AS total
                FROM think_gas_transaction
                WHERE transaction_date >= %s AND transaction_date < %s AND is_sale = true
                GROUP BY wk
            """, (start, end))
            rows = {r[0]: float(r[1]) for r in cr.fetchall()}
            return [rows.get('W1', 0), rows.get('W2', 0), rows.get('W3', 0), rows.get('W4', 0)]

        last_month_weekly = get_weekly_sales(last_month_start, this_month_start)
        this_month_weekly = get_weekly_sales(this_month_start, next_month_start)

        # Sales By Outlet — top outlets by total sale amount
        cr.execute("""
            SELECT outlet_name, COALESCE(SUM(amount), 0) AS total
            FROM think_gas_transaction
            WHERE is_sale = true AND outlet_name IS NOT NULL AND outlet_name != ''
            GROUP BY outlet_name
            ORDER BY total DESC
            LIMIT 10
        """)
        outlet_sales_rows = cr.fetchall()
        outlet_sales_labels = [r[0] for r in outlet_sales_rows]
        outlet_sales_values = [float(r[1]) for r in outlet_sales_rows]

        cr.execute('SELECT COUNT(*) FROM think_gas_transaction')
        total_txn_count = int(cr.fetchone()[0])

        return {
            'today_sale': round(float(today_sale), 2),
            'today_load': round(float(today_load), 2),
            'month_sale': round(float(month_sale), 2),
            'month_load': round(float(month_load), 2),
            'till_now_sale': round(float(till_sale), 2),
            'till_now_load': round(float(till_load), 2),
            'ccms_balance': ccms_balance,
            'card_balance': 0,
            'chart_labels': chart_labels,
            'chart_txn_count': chart_txn_count,
            'chart_sales_vol': chart_sales_vol,
            'chart_active_cards': chart_active_cards,
            'chart_monthly_load': chart_monthly_load,
            'pct_txn': pct_change(chart_txn_count),
            'pct_sales': pct_change(chart_sales_vol),
            'pct_cards': pct_change(chart_active_cards),
            'pct_load': pct_change(chart_monthly_load),
            'transactions': transactions,
            'cards_list': cards_list,
            'measure_labels': measure_labels,
            'measure_txn_counts': measure_txn_counts,
            'measure_amounts': measure_amounts,
            'last_month_weekly': last_month_weekly,
            'this_month_weekly': this_month_weekly,
            'outlet_sales_labels': outlet_sales_labels,
            'outlet_sales_values': outlet_sales_values,
            'total_txn_count': total_txn_count,
        }

    @api.model
    def get_report_transactions(self, card_number=None, txn_type=None, start_date=None, end_date=None, page=1):
        per_page = 20
        cr = self.env.cr

        conditions = []
        params = []
        if card_number and card_number != 'all':
            conditions.append("card_number = %s")
            params.append(card_number)
        if txn_type and txn_type != 'all':
            conditions.append("transaction_type = %s")
            params.append(txn_type)
        if start_date:
            conditions.append("DATE(transaction_date) >= %s")
            params.append(start_date)
        if end_date:
            conditions.append("DATE(transaction_date) <= %s")
            params.append(end_date)

        where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

        cr.execute("SELECT COUNT(*) FROM think_gas_transaction " + where, params)
        total = int(cr.fetchone()[0])

        offset = (page - 1) * per_page
        cr.execute("""
            SELECT transaction_id, card_number, transaction_type, outlet_name,
                   amount, transaction_date
            FROM think_gas_transaction
            """ + where + """
            ORDER BY transaction_date DESC
            LIMIT %s OFFSET %s
        """, params + [per_page, offset])

        rows = cr.fetchall()
        transactions = []
        for r in rows:
            transactions.append({
                'txn_id': r[0] or 0,
                'card_number': r[1] or '—',
                'transaction_type': r[2] or '—',
                'outlet_name': (r[3] or '—').strip(),
                'amount': round(r[4] or 0, 2),
                'transaction_date': r[5].strftime('%d-%m-%Y %I:%M:%S %p') if r[5] else '—',
                'month_label': r[5].strftime('%B, %Y') if r[5] else '—',
            })

        cr.execute("SELECT DISTINCT transaction_type FROM think_gas_transaction WHERE transaction_type IS NOT NULL ORDER BY transaction_type")
        txn_types = [r[0] for r in cr.fetchall()]

        return {
            'transactions': transactions,
            'total': total,
            'page': page,
            'per_page': per_page,
            'txn_types': txn_types,
        }

    @api.model
    def get_pdf_report_data(self, card_number=None, txn_type=None, start_date=None, end_date=None):
        cr = self.env.cr
        ICP = self.env['ir.config_parameter'].sudo()

        conditions = []
        params = []
        if card_number and card_number != 'all':
            conditions.append("card_number = %s")
            params.append(card_number)
        if txn_type and txn_type != 'all':
            conditions.append("transaction_type = %s")
            params.append(txn_type)
        if start_date:
            conditions.append("DATE(transaction_date) >= %s")
            params.append(start_date)
        if end_date:
            conditions.append("DATE(transaction_date) <= %s")
            params.append(end_date)

        where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

        cr.execute("""
            SELECT transaction_id, card_number, vehicle_reg, transaction_type,
                   outlet_name, amount, cng_qty_kg, transaction_date
            FROM think_gas_transaction
            """ + where + """
            ORDER BY transaction_date DESC
        """, params)

        rows = cr.fetchall()
        transactions = []
        ccms_sale_amt = 0.0
        card_sale_amt = 0.0
        bank_pg_load = 0.0
        neft_rtgs_load = 0.0

        for r in rows:
            ttype = (r[3] or '').strip()
            outlet = (r[4] or '—').strip()
            amt = round(float(r[5] or 0), 2)
            qty = round(float(r[6] or 0), 3)
            txn_date = r[7]

            if 'CCMS Sale' in ttype:
                ccms_sale_amt += amt
            elif 'Card Sale' in ttype:
                card_sale_amt += amt
            elif 'Bank' in ttype or 'PG' in ttype:
                bank_pg_load += amt
            elif 'NEFT' in ttype or 'RTGS' in ttype or 'UPI' in ttype:
                neft_rtgs_load += amt

            transactions.append({
                'txn_id': r[0] or 0,
                'card_number': r[1] or '—',
                'vehicle_reg': r[2] or '',
                'transaction_type': ttype or '—',
                'outlet_name': outlet,
                'amount': amt,
                'quantity': qty,
                'transaction_date': txn_date.strftime('%d-%m-%Y %I:%M:%S %p') if txn_date else '—',
            })

        ccms_balance = float(ICP.get_param('think_gas.ccms_balance', '0') or 0)

        return {
            'transactions': transactions,
            'summary': {
                'card_sale_amt': round(card_sale_amt, 2),
                'ccms_sale_amt': round(ccms_sale_amt, 2),
                'bank_pg_load': round(bank_pg_load, 2),
                'neft_rtgs_load': round(neft_rtgs_load, 2),
                'card_balance': 0,
                'ccms_balance': round(ccms_balance, 2),
            },
            'start_date': start_date or '',
            'end_date': end_date or '',
        }

    @api.model
    def _upsert_transactions(self, raw_list):
        """Create new transactions from raw API list; skip existing (by transaction_id)."""
        if not raw_list:
            return 0

        existing_ids = set(self.search([]).mapped('transaction_id'))
        created = 0

        for raw in raw_list:
            txn_id = raw.get('TransactionId')
            if not txn_id or txn_id in existing_ids:
                continue

            card_num = (raw.get('CardNumber') or '').strip()
            vals = {
                'transaction_id': txn_id,
                'card_number': card_num or False,
                'customer_code': raw.get('CustomerCode', ''),
                'vehicle_reg': raw.get('VehicleRegistrationNo', ''),
                'transaction_date': self._parse_txn_date(raw.get('TransactionDate', '')),
                'transaction_type': raw.get('TransactionType', ''),
                'amount': raw.get('TxnAmount', 0.0),
                'balance': raw.get('Balance', 0.0),
                'outlet_name': (raw.get('OutletName') or '').strip(),
                'location': raw.get('Location', ''),
                'cng_qty_kg': raw.get('CNGQuantity') or 0.0,
            }
            self.create(vals)
            existing_ids.add(txn_id)
            created += 1

        return created

    @api.model
    def _update_card_balances(self):
        """
        All CCMS cards share one master balance pool (CustomerBalance).
        Write the current CCMS balance from ir.config_parameter to every active card.
        """
        ICP = self.env['ir.config_parameter'].sudo()
        ccms_balance_str = ICP.get_param('think_gas.ccms_balance', '0')
        try:
            ccms_balance = float(ccms_balance_str)
        except (ValueError, TypeError):
            ccms_balance = 0.0

        cards = self.env['think.gas.card'].search([])
        if cards and ccms_balance:
            cards.write({
                'card_balance': ccms_balance,
                'balance_last_updated': fields.Datetime.now(),
            })

    @api.model
    def action_sync_recent(self, days=30):
        """
        Sync transactions for the last `days` days, one day at a time.
        Called from cron and manual button. Returns notification action.
        """
        token = self._get_token()
        today = date.today()
        start = today - timedelta(days=days - 1)
        total_new = 0

        current = start
        while current <= today:
            raw = self._fetch_txns_for_range(token, current, current)
            total_new += self._upsert_transactions(raw)
            current += timedelta(days=1)

        self._update_card_balances()
        ICP = self.env['ir.config_parameter'].sudo()
        ICP.set_param('think_gas.txn_last_synced', datetime.now().strftime('%d-%m-%Y %H:%M'))
        _logger.info('Think Gas: synced %d new transactions (last %d days).', total_new, days)

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Transactions Synced'),
                'message': _('%d new transactions imported from Think Gas (last %d days).') % (total_new, days),
                'type': 'success',
                'sticky': False,
            },
        }

    @api.model
    def action_full_history_sync(self):
        """
        Sync ALL historical transactions month by month from 2024 onwards.
        This may take a while — run manually from the UI.
        """
        token = self._get_token()
        today = date.today()
        # Start from Feb 2024 (card joined date from profile API)
        start = date(2024, 2, 1)
        total_new = 0

        current = start
        while current <= today:
            raw = self._fetch_txns_for_range(token, current, current)
            total_new += self._upsert_transactions(raw)
            current += timedelta(days=1)

        self._update_card_balances()
        ICP = self.env['ir.config_parameter'].sudo()
        ICP.set_param('think_gas.txn_last_synced', datetime.now().strftime('%d-%m-%Y %H:%M'))
        _logger.info('Think Gas full history: %d new transactions imported.', total_new)

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Full History Sync Complete'),
                'message': _('%d total new transactions imported from Think Gas history.') % total_new,
                'type': 'success',
                'sticky': True,
            },
        }
