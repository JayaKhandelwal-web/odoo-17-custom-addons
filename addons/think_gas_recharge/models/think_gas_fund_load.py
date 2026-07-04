# -*- coding: utf-8 -*-
import json
import logging
import re
import uuid
from datetime import datetime

import requests

from odoo import api, fields, models, _
from odoo.exceptions import UserError

THINKGAS_AUTH_URL = 'https://cardsapi.think-gas.com/ThinkGasAuthorizationAPI/oauth2/token'
THINKGAS_API_BASE = 'https://cardsapi.think-gas.com/ThinkGasAPI/'
THINKGAS_CLIENT_ID = '099153c2625149bc8ecb3e85e03f00221'

_logger = logging.getLogger(__name__)

CASHFREE_URLS = {
    'sandbox': 'https://sandbox.cashfree.com/payout',
    'production': 'https://api.cashfree.com/payout',
}

# Think Gas NEFT beneficiary — virtual account unique to Annapurna Travels
THINKGAS_BENEFICIARY_ID = 'THINKGAS_ANNAPURNA'
THINKGAS_BANK_ACCOUNT = 'ZTHKGB000000021684'
THINKGAS_IFSC = 'INDB0000005'
THINKGAS_BENEFICIARY_NAME = 'THINK GAS BHOPAL PRIVATE LIMITED'
THINKGAS_BENEFICIARY_EMAIL = 'accounts@thinkgas.in'
THINKGAS_BENEFICIARY_PHONE = '9999999999'

TRANSFER_STATE_MAP = {
    'SUCCESS': 'success',
    'FAILED': 'failed',
    'REVERSED': 'failed',
    'PENDING': 'pending',
    'FLAGGED': 'pending',
}


class ThinkGasFundLoad(models.Model):
    _name = 'think.gas.fund.load'
    _description = 'Think Gas CCMS Fund Load'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _rec_name = 'name'
    _order = 'create_date desc'

    name = fields.Char(
        string='Reference',
        readonly=True,
        default='New',
        copy=False,
    )
    amount = fields.Float(
        string='Top-up Amount (₹)',
        required=True,
        digits=(10, 2),
        tracking=True,
    )
    state = fields.Selection(
        selection=[
            ('draft', 'Draft'),
            ('confirmed', 'Confirmed'),
            ('payout_pending', 'Payment Sent'),
            ('credited', 'CCMS Credited'),
            ('failed', 'Failed'),
        ],
        string='Status',
        default='draft',
        tracking=True,
        copy=False,
    )
    notes = fields.Text(string='Notes / Reason')

    # ── Cashfree payout tracking ──────────────────────────────────────────────
    cashfree_transfer_id = fields.Char(string='Cashfree Transfer ID', readonly=True, copy=False)
    cashfree_payout_reference = fields.Char(string='Cashfree Reference', readonly=True, copy=False)
    cashfree_payout_state = fields.Selection(
        selection=[
            ('not_initiated', 'Not Initiated'),
            ('pending', 'Pending'),
            ('success', 'Success'),
            ('failed', 'Failed'),
        ],
        string='Payout Status',
        default='not_initiated',
        readonly=True,
        copy=False,
    )
    cashfree_utr = fields.Char(string='UTR Number', readonly=True, copy=False,
        help='Bank UTR after successful NEFT transfer to Think Gas.')
    cashfree_failure_reason = fields.Char(string='Failure Reason', readonly=True, copy=False)

    # ── Think Gas credit confirmation ─────────────────────────────────────────
    ccms_credited = fields.Boolean(
        string='CCMS Balance Updated',
        default=False,
        tracking=True,
        help='Check this once the balance reflects on the Think Gas portal.',
    )
    ccms_balance_before = fields.Float(string='CCMS Balance Before (₹)', digits=(10, 2), readonly=True)
    ccms_balance_after = fields.Float(string='CCMS Balance After (₹)', digits=(10, 2), tracking=True)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('think.gas.fund.load') or 'TGL/NEW'
        return super().create(vals_list)

    # ── Cashfree helpers ──────────────────────────────────────────────────────

    def _get_cashfree_config(self):
        ICP = self.env['ir.config_parameter'].sudo()
        client_id = ICP.get_param('cashfree_payout.client_id', '')
        client_secret = ICP.get_param('cashfree_payout.client_secret', '')
        environment = ICP.get_param('cashfree_payout.environment', 'sandbox')
        if not client_id or not client_secret:
            raise UserError(_(
                'Cashfree API credentials are not configured.\n'
                'Go to Settings → Cashfree Payout and enter your Client ID and Secret.'
            ))
        return {
            'client_id': client_id,
            'client_secret': client_secret,
            'base_url': CASHFREE_URLS.get(environment, CASHFREE_URLS['sandbox']),
        }

    def _cashfree_headers(self, config):
        return {
            'x-client-id': config['client_id'],
            'x-client-secret': config['client_secret'],
            'x-api-version': '2024-01-01',
            'Content-Type': 'application/json',
        }

    def _ensure_thinkgas_beneficiary(self, config):
        """Register Think Gas virtual account as Cashfree beneficiary (idempotent)."""
        payload = {
            'beneficiary_id': THINKGAS_BENEFICIARY_ID,
            'beneficiary_name': THINKGAS_BENEFICIARY_NAME,
            'beneficiary_instrument_details': {
                'bank_account_number': THINKGAS_BANK_ACCOUNT,
                'bank_ifsc': THINKGAS_IFSC,
            },
            'beneficiary_contact_details': {
                'beneficiary_email': THINKGAS_BENEFICIARY_EMAIL,
                'beneficiary_phone': THINKGAS_BENEFICIARY_PHONE,
            },
        }
        url = '{}/beneficiary'.format(config['base_url'])
        try:
            resp = requests.post(url, headers=self._cashfree_headers(config),
                                 data=json.dumps(payload), timeout=15)
            resp_data = resp.json()
        except requests.exceptions.RequestException as e:
            raise UserError(_('Cashfree API error: %s') % str(e))

        if resp.status_code in (200, 201):
            _logger.info('Cashfree: Think Gas beneficiary registered.')
            return THINKGAS_BENEFICIARY_ID
        if resp.status_code == 409 or 'already exist' in str(resp_data).lower():
            _logger.info('Cashfree: Think Gas beneficiary already exists.')
            return THINKGAS_BENEFICIARY_ID

        raise UserError(
            _('Cashfree: Could not register Think Gas beneficiary.\nError: %s')
            % resp_data.get('message', resp.text)
        )

    def _initiate_cashfree_transfer(self, config):
        reference = 'TGL-{}-{}'.format(self.id, uuid.uuid4().hex[:8].upper())
        remarks = re.sub(r'[^a-zA-Z0-9\s]', '', 'CCMS Top Up Annapurna Travels %s' % self.name)
        remarks = re.sub(r'\s+', ' ', remarks).strip()[:70]

        payload = {
            'transfer_id': reference,
            'transfer_amount': self.amount,
            'transfer_currency': 'INR',
            'beneficiary_details': {'beneficiary_id': THINKGAS_BENEFICIARY_ID},
            'transfer_remarks': remarks,
        }
        url = '{}/transfers'.format(config['base_url'])
        try:
            resp = requests.post(url, headers=self._cashfree_headers(config),
                                 data=json.dumps(payload), timeout=15)
            resp_data = resp.json()
        except requests.exceptions.RequestException as e:
            raise UserError(_('Cashfree transfer error: %s') % str(e))

        if resp.status_code in (200, 201):
            cf_transfer_id = resp_data.get('transfer_id') or resp_data.get('cf_transfer_id', '')
            return reference, cf_transfer_id

        raise UserError(
            _('Cashfree transfer failed.\nError: %s') % resp_data.get('message', resp.text)
        )

    # ── Actions ───────────────────────────────────────────────────────────────

    def action_confirm(self):
        self._check_access()
        for rec in self:
            if rec.state != 'draft':
                raise UserError(_('Only draft fund loads can be confirmed.'))
            if rec.amount <= 0:
                raise UserError(_('Amount must be greater than zero.'))

            # Snapshot current CCMS balance
            ICP = self.env['ir.config_parameter'].sudo()
            current_balance = float(ICP.get_param('think_gas.ccms_balance', 0))
            rec.write({
                'state': 'confirmed',
                'ccms_balance_before': current_balance,
            })

    def action_pay_via_cashfree(self):
        self.ensure_one()
        self._check_access()
        if self.state != 'confirmed':
            raise UserError(_('Please confirm the fund load before initiating payment.'))
        if self.cashfree_payout_state == 'success':
            raise UserError(_('Payment has already been successfully initiated.'))

        config = self._get_cashfree_config()
        self._ensure_thinkgas_beneficiary(config)
        reference, cf_transfer_id = self._initiate_cashfree_transfer(config)

        self.write({
            'state': 'payout_pending',
            'cashfree_payout_state': 'pending',
            'cashfree_payout_reference': reference,
            'cashfree_transfer_id': cf_transfer_id,
            'cashfree_failure_reason': False,
        })
        self.message_post(body=_(
            '<b>NEFT payout initiated via Cashfree.</b><br/>'
            'Beneficiary: %s<br/>'
            'Account: %s | IFSC: %s<br/>'
            'Amount: ₹%.2f | Reference: %s<br/>'
            '<i>Once Think Gas credits the CCMS balance, click "Refresh Status" '
            'then update the CCMS balance.</i>'
        ) % (THINKGAS_BENEFICIARY_NAME, THINKGAS_BANK_ACCOUNT, THINKGAS_IFSC, self.amount, reference))

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('NEFT Payout Initiated'),
                'message': _('₹%.2f NEFT to Think Gas. Ref: %s') % (self.amount, reference),
                'type': 'success',
                'sticky': False,
            },
        }

    def action_refresh_status(self):
        self.ensure_one()
        self._check_access()
        if self.cashfree_payout_state not in ('pending',):
            raise UserError(_('Status refresh is only for pending transfers.'))

        config = self._get_cashfree_config()
        url = '{}/transfers/{}'.format(config['base_url'], self.cashfree_payout_reference)
        try:
            resp = requests.get(url, headers=self._cashfree_headers(config), timeout=15)
            resp_data = resp.json()
        except requests.exceptions.RequestException as e:
            raise UserError(_('Cashfree API error: %s') % str(e))

        if resp.status_code != 200:
            raise UserError(_('Could not fetch status: %s') % resp_data.get('message', resp.text))

        cf_status = (resp_data.get('transfer_status') or resp_data.get('status') or '').upper()
        odoo_cf_state = TRANSFER_STATE_MAP.get(cf_status, 'pending')
        utr = resp_data.get('bank_account_utr') or resp_data.get('utr', '')
        failure_reason = resp_data.get('reason') or resp_data.get('failure_reason', '') or ''

        vals = {'cashfree_payout_state': odoo_cf_state, 'cashfree_utr': utr}

        if odoo_cf_state == 'success':
            vals['cashfree_failure_reason'] = False
            self.message_post(body=_(
                '<b>NEFT transfer confirmed by Cashfree!</b><br/>'
                'UTR: %s | Amount: ₹%.2f<br/>'
                '<i>Please verify the balance on the Think Gas portal, '
                'then enter the updated CCMS balance and tick "CCMS Balance Updated".</i>'
            ) % (utr or 'N/A', self.amount))
        elif odoo_cf_state == 'failed':
            vals['state'] = 'failed'
            vals['cashfree_failure_reason'] = failure_reason
            self.message_post(body=_(
                '<b>NEFT transfer failed!</b><br/>Reason: %s'
            ) % (failure_reason or 'Unknown'))
            self._notify_failure()

        self.write(vals)
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Status Refreshed'),
                'message': _('Cashfree transfer status: %s') % cf_status,
                'type': 'success' if odoo_cf_state == 'success' else 'warning',
                'sticky': False,
            },
        }

    def action_mark_ccms_credited(self):
        """Manager confirms CCMS balance is updated on Think Gas portal."""
        self.ensure_one()
        self._check_access()
        if self.cashfree_payout_state != 'success':
            raise UserError(_('NEFT transfer must be confirmed successful before marking CCMS credited.'))
        if not self.ccms_balance_after:
            raise UserError(_('Please enter the updated CCMS Balance After value before marking as credited.'))

        # Update the system-wide CCMS balance
        self.env['ir.config_parameter'].sudo().set_param(
            'think_gas.ccms_balance', str(self.ccms_balance_after)
        )
        self.write({'state': 'credited', 'ccms_credited': True})
        self.message_post(body=_(
            '<b>CCMS Balance updated.</b><br/>'
            'Previous: ₹%.2f → New: ₹%.2f (+₹%.2f)'
        ) % (self.ccms_balance_before, self.ccms_balance_after, self.amount))

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('CCMS Balance Updated'),
                'message': _('New CCMS Balance: ₹%.2f') % self.ccms_balance_after,
                'type': 'success',
                'sticky': False,
            },
        }

    def action_reset_draft(self):
        for rec in self:
            if rec.state not in ('failed',):
                raise UserError(_('Only failed fund loads can be reset.'))
            rec.write({
                'state': 'draft',
                'cashfree_payout_state': 'not_initiated',
                'cashfree_transfer_id': False,
                'cashfree_payout_reference': False,
                'cashfree_utr': False,
                'cashfree_failure_reason': False,
            })

    def _notify_failure(self):
        ICP = self.env['ir.config_parameter'].sudo()
        notify_email = ICP.get_param('cashfree_payout.notify_email', '')
        if not notify_email:
            return
        mail = self.env['mail.mail'].sudo().create({
            'subject': 'Think Gas Fund Load Failed: %s' % self.name,
            'body_html': (
                '<p>Think Gas CCMS fund load failed.</p>'
                '<p><b>Reference:</b> {name}<br/>'
                '<b>Amount:</b> ₹{amount}<br/>'
                '<b>Reason:</b> {reason}</p>'
            ).format(name=self.name, amount=self.amount, reason=self.cashfree_failure_reason or 'Unknown'),
            'email_to': notify_email,
        })
        mail.send()

    # ── Think Gas API: balance sync ───────────────────────────────────────────

    @api.model
    def _thinkgas_login(self):
        """OAuth2 login to Think Gas API. Returns access_token string."""
        ICP = self.env['ir.config_parameter'].sudo()
        username = ICP.get_param('think_gas.portal_username', '')
        password = ICP.get_param('think_gas.portal_password', '')
        if not username or not password:
            raise UserError(_(
                'Think Gas portal credentials are not configured.\n'
                'Go to Settings → Think Gas Recharge and enter your portal username and password.'
            ))
        payload = (
            'grant_type=password'
            '&username=' + requests.utils.quote(username) +
            '&password=' + requests.utils.quote(password) +
            '&client_id=' + THINKGAS_CLIENT_ID
        )
        try:
            resp = requests.post(
                THINKGAS_AUTH_URL,
                data=payload,
                headers={'Content-Type': 'application/x-www-form-urlencoded'},
                timeout=15,
            )
            resp.raise_for_status()
            data = resp.json()
        except requests.exceptions.RequestException as e:
            raise UserError(_('Think Gas login failed: %s') % str(e))

        token = data.get('access_token', '')
        if not token:
            raise UserError(_('Think Gas login failed: no token in response. Check your username and password.'))
        return token

    @api.model
    def _thinkgas_fetch_balance(self, token):
        """
        Fetch CCMS balance from Think Gas API.
        Returns (ccms_balance, card_list) where card_list is a list of dicts.
        """
        try:
            resp = requests.get(
                THINKGAS_API_BASE + 'api/UserManagement/GetCustomerCardDetails',
                headers={'Authorization': 'Bearer ' + token},
                timeout=15,
            )
            resp.raise_for_status()
            cards = resp.json()
        except requests.exceptions.RequestException as e:
            raise UserError(_('Think Gas balance fetch failed: %s') % str(e))

        if not isinstance(cards, list) or not cards:
            raise UserError(_('Think Gas API returned unexpected data: %s') % str(cards)[:200])

        # CustomerBalance is the CCMS master balance (same on every card record)
        ccms_balance = cards[0].get('CustomerBalance', 0.0)
        return ccms_balance, cards

    @api.model
    def action_sync_thinkgas_balance(self):
        """
        Button / cron action: login to Think Gas, fetch live CCMS balance,
        update system config, alert if low.
        """
        token = self._thinkgas_login()
        ccms_balance, cards = self._thinkgas_fetch_balance(token)

        ICP = self.env['ir.config_parameter'].sudo()
        ICP.set_param('think_gas.ccms_balance', str(ccms_balance))
        ICP.set_param('think_gas.last_synced', datetime.now().strftime('%d-%m-%Y %H:%M'))

        # Sync card-level details back to think.gas.card records
        self._sync_card_details(cards)

        # Check low balance alert
        threshold = float(ICP.get_param('think_gas.low_balance_threshold', 2000))
        if ccms_balance < threshold:
            self._send_low_balance_alert(ccms_balance, threshold)

        _logger.info('Think Gas balance synced: CCMS=%.2f', ccms_balance)
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Balance Synced'),
                'message': _('Think Gas CCMS Balance: ₹%.2f (synced from portal)') % ccms_balance,
                'type': 'success' if ccms_balance >= threshold else 'warning',
                'sticky': False,
            },
        }

    @api.model
    def _sync_card_details(self, cards):
        """Update think.gas.card records with live status from Think Gas API."""
        Card = self.env['think.gas.card'].sudo()
        for c in cards:
            card_number = c.get('CardNumber', '')
            status = (c.get('Status') or '').upper()
            if not card_number:
                continue
            card = Card.search([('card_number', '=', card_number)], limit=1)
            state_map = {'ACTIVE': 'active', 'BLOCKED': 'blocked', 'EXPIRED': 'expired'}
            new_state = state_map.get(status, 'active')
            if card:
                card.write({'state': new_state})
            else:
                Card.create({'card_number': card_number, 'state': new_state})

    @api.model
    def _send_low_balance_alert(self, balance, threshold):
        ICP = self.env['ir.config_parameter'].sudo()
        alert_email = ICP.get_param('think_gas.alert_email', '')
        if not alert_email:
            return
        mail = self.env['mail.mail'].sudo().create({
            'subject': '⚠️ Think Gas CCMS Balance Low — ₹%.2f' % balance,
            'body_html': (
                '<p><b>Warning:</b> Your Think Gas CCMS Balance has fallen below the alert threshold.</p>'
                '<p><b>Current Balance:</b> ₹%.2f<br/>'
                '<b>Alert Threshold:</b> ₹%.2f</p>'
                '<p>Please initiate a fund top-up in Odoo to avoid disruption to fleet CNG refuelling.</p>'
            ) % (balance, threshold),
            'email_to': alert_email,
        })
        mail.send()

    def _check_access(self):
        if not self.env.user.has_group('think_gas_recharge.group_think_gas_manager'):
            raise UserError(_(
                'You do not have permission to perform this action.\n'
                'Contact your administrator to be added to the "Think Gas Manager" group.'
            ))
