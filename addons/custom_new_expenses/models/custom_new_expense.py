import json
import logging
import requests
import uuid
import re
import base64
import io
from PyPDF2 import PdfFileMerger, PdfFileReader
from PIL import Image
from odoo import api, fields, models, _
from odoo.exceptions import UserError, ValidationError
from odoo.tools import Markup

_logger = logging.getLogger(__name__)

class CustomNewExpense(models.Model):
    _name = 'custom.new.expense'
    _description = 'Custom New Expense'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'expense_date desc, id desc'

    state = fields.Selection([
        ('draft', 'To Submit'),
        ('submitted', 'Submitted'),
        ('approved', 'Approved'),
        ('paid', 'Paid'),
        ('failed', 'Failed'),
        ('rejected', 'Rejected'),
    ], string='Status', default='draft', tracking=True, copy=False)

    name = fields.Char(string='Expense Name (Description)', required=True, tracking=True)
    category_id = fields.Many2one('product.product', string='Category', domain=[('can_be_expensed', '=', True)], required=True, tracking=True)
    expense_date = fields.Date(string='Expense Date', default=fields.Date.context_today, required=True, tracking=True)
    
    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, default=lambda self: self.env.user.employee_id, tracking=True)
    manager_id = fields.Many2one('hr.employee', string='Manager', compute='_compute_manager_id', store=True, tracking=True)
    is_current_user_manager = fields.Boolean(compute='_compute_is_current_user_manager')
    
    expense_line_ids = fields.One2many('custom.new.expense.line', 'expense_id', string='Expense Lines')
    
    total_amount = fields.Monetary(string='Total Amount', compute='_compute_total_amount', store=True)
    currency_id = fields.Many2one('res.currency', string='Currency', related='employee_id.company_id.currency_id')

    available_balance = fields.Monetary(string="Available Balance", compute="_compute_available_balance")

    transfer_id = fields.Char(string='Transfer ID', readonly=True, copy=False)
    cf_transfer_id = fields.Char(string='CF Transfer ID', readonly=True, copy=False)
    payout_status = fields.Char(string='Payout Status', readonly=True, copy=False)
    payout_status_code = fields.Char(string='Status Code', readonly=True, copy=False)
    payout_description = fields.Text(string='Status Description', readonly=True, copy=False)
    payout_utr = fields.Char(string='UTR Number', readonly=True, copy=False)

    # ── Employee Bank Account Details (shown during Cashfree payment) ─────────
    employee_bank_account_no = fields.Char(
        string='Account Number',
        related='employee_id.bank_account_id.acc_number',
        readonly=True,
    )
    employee_bank_name = fields.Char(
        string='Bank Name',
        related='employee_id.bank_account_id.bank_id.name',
        readonly=True,
    )
    employee_bank_ifsc = fields.Char(
        string='IFSC Code',
        related='employee_id.bank_account_id.bank_id.bic',
        readonly=True,
    )
    employee_bank_holder = fields.Char(
        string='Account Holder Name',
        related='employee_id.bank_account_id.acc_holder_name',
        readonly=True,
    )
    employee_bank_verified = fields.Selection(
        related='employee_id.bank_account_id.cashfree_bank_verified',
        string='Bank Verification Status',
        readonly=True,
    )
    employee_bank_verified_name = fields.Char(
        related='employee_id.bank_account_id.cashfree_verified_name',
        string='Verified Name at Bank',
        readonly=True,
    )
    employee_bank_verify_message = fields.Char(
        related='employee_id.bank_account_id.cashfree_verify_message',
        string='Verification Message',
        readonly=True,
    )

    @api.model
    def get_expense_dashboard(self):
        expense_state = {
            'draft': {
                'description': _('to submit'),
                'amount': 0.0,
                'tooltip': _("Expenses that need to be submitted to the approver."),
                'currency': self.env.company.currency_id.id,
            },
            'submitted': {
                'description': _('under validation'),
                'amount': 0.0,
                'tooltip': _("Expenses from which the report has been submitted to the approver and is waiting for approval."),
                'currency': self.env.company.currency_id.id,
            },
            'approved': {
                'description': _('to be reimbursed'),
                'amount': 0.0,
                'tooltip': _("Expenses paid by employee that are approved but not paid yet."),
                'currency': self.env.company.currency_id.id,
            }
        }
        
        expenses = self.env['custom.new.expense']._read_group(
            [('state', 'in', ['draft', 'submitted', 'approved'])],
            ['state'], ['total_amount:sum']
        )
        for state, total_amount_sum in expenses:
            expense_state[state]['amount'] += total_amount_sum
            
        is_manager = self.env.user.has_group('hr_expense.group_hr_expense_manager')
        balance = 0.0
        if is_manager:
            balance = self._get_cashfree_balance()
            
        return {
            'expense_state': expense_state,
            'is_manager': is_manager,
            'available_balance': balance,
            'currency': self.env.company.currency_id.id,
        }

    def action_submit(self):
        for record in self:
            record.state = 'submitted'

    def action_reject(self):
        self.ensure_one()
        self._check_not_own_expense()
        return {
            'name': _('Reject Expense'),
            'type': 'ir.actions.act_window',
            'view_mode': 'form',
            'res_model': 'custom.new.expense.reject.wizard',
            'target': 'new',
            'context': {'default_expense_id': self.id},
        }

    def _check_not_own_expense(self):
        for record in self:
            if record.employee_id.user_id == self.env.user:
                raise UserError(_("You cannot approve or reject your own expense. Please ask another manager or administrator."))

    def action_approve(self):
        self._check_not_own_expense()
        for record in self:
            if not record.is_current_user_manager:
                raise UserError(_("Only a manager or administrator can approve this expense."))
            if record.employee_id and hasattr(record.employee_id, 'manager_ids') and record.employee_id.manager_ids:
                manager_users = record.employee_id.manager_ids.mapped('user_id')
                if not manager_users:
                    raise UserError(_("None of the assigned managers are linked to Odoo user accounts. Please contact an administrator."))
                if self.env.user not in manager_users:
                    raise UserError(_("Only one of the assigned managers (%s) can approve this expense. Please contact your manager.") % 
                                    ", ".join(record.employee_id.manager_ids.mapped('name')))
            elif record.manager_id:
                if not record.manager_id.user_id:
                    raise UserError(_("The manager (%s) is not linked to an Odoo user account. Please contact an administrator.") % record.manager_id.name)
                if record.manager_id.user_id != self.env.user:
                    raise UserError(_("Only the manager (%s) can approve this expense. Please contact your manager.") % record.manager_id.name)
            record.state = 'approved'

    def _get_cashfree_config(self):
        ICP = self.env['ir.config_parameter'].sudo()
        client_id = ICP.get_param('cashfree_payout.client_id', '')
        client_secret = ICP.get_param('cashfree_payout.client_secret', '')
        environment = ICP.get_param('cashfree_payout.environment', 'sandbox')

        if not client_id or not client_secret:
            raise UserError(_('Cashfree API credentials are not configured.\nGo to Settings → Cashfree Payout and enter your Client ID and Secret.'))
        return {
            'client_id': client_id,
            'client_secret': client_secret,
            'base_url': 'https://api.cashfree.com/payout' if environment == 'production' else 'https://sandbox.cashfree.com/payout',
        }

    def _cashfree_headers(self, config):
        return {
            'x-client-id': config['client_id'],
            'x-client-secret': config['client_secret'],
            'x-api-version': '2024-01-01',
            'Content-Type': 'application/json',
        }

    def _cashfree_beneficiary_exists(self, config, beneficiary_id):
        """Check if a beneficiary exists in Cashfree via GET. Returns (exists: bool, data: dict)."""
        try:
            get_url = '{}/beneficiary/{}'.format(config['base_url'], beneficiary_id)
            resp = requests.get(get_url, headers=self._cashfree_headers(config), timeout=15)
            _logger.info('Cashfree GET beneficiary %s: status=%s body=%s', beneficiary_id, resp.status_code, resp.text[:300])
            if resp.status_code == 200:
                data = resp.json()
                # Cashfree sometimes returns 200 with embedded error object
                # A real beneficiary response will have beneficiary_id or beneId
                if data.get('beneficiary_id') or data.get('beneId'):
                    _logger.info('Cashfree: Beneficiary %s confirmed to exist.', beneficiary_id)
                    return True, data
                # 200 with embedded error (no beneficiary_id) = doesn't really exist
                return False, data
            return False, {}
        except Exception as e:
            _logger.warning('Cashfree: Error checking beneficiary existence: %s', e)
            return False, {}

    def _cashfree_find_beneficiary_by_account(self, config, acc_number, ifsc):
        """
        Search Cashfree for a beneficiary by bank account number and IFSC using the V1 API.
        Cashfree V2 has no list/search endpoint, but V1's getBeneficiary supports
        searching by bankAccount + bankIfsc query params.
        Returns the beneficiary_id (beneId) if found, else None.
        """
        try:
            ICP = self.env['ir.config_parameter'].sudo()
            environment = ICP.get_param('cashfree_payout.environment', 'sandbox')
            v1_base = 'https://payout-api.cashfree.com' if environment == 'production' else 'https://payout-gamma.cashfree.com'

            # Step 1: Authenticate with V1 API to get a token
            auth_url = '{}/payout/v1/authorize'.format(v1_base)
            auth_headers = {
                'X-Client-Id': config['client_id'],
                'X-Client-Secret': config['client_secret'],
                'Content-Type': 'application/json',
            }
            auth_resp = requests.post(auth_url, headers=auth_headers, timeout=10)
            auth_data = auth_resp.json()
            _logger.info('Cashfree V1 auth response [%s]: status=%s', auth_resp.status_code, auth_data.get('status'))

            if auth_data.get('status') != 'SUCCESS':
                _logger.warning('Cashfree V1 auth failed: %s', auth_data)
                return None

            token = auth_data['data']['token']

            # Step 2: Search beneficiary by bank account + IFSC
            search_url = '{}/payout/v1/getBeneficiary'.format(v1_base)
            search_headers = {
                'Authorization': 'Bearer {}'.format(token),
                'Content-Type': 'application/json',
            }
            params = {'bankAccount': acc_number, 'bankIfsc': ifsc}
            resp = requests.get(search_url, headers=search_headers, params=params, timeout=15)
            data = resp.json()
            _logger.info('Cashfree V1 getBeneficiary response [%s]: %s', resp.status_code, str(data)[:500])

            if data.get('status') == 'SUCCESS':
                bene_data = data.get('data', {})
                bene_id = bene_data.get('beneId') or bene_data.get('beneficiaryId') or bene_data.get('beneficiary_id')
                if bene_id:
                    _logger.info('Cashfree V1: Found existing beneficiary ID "%s" for account %s.', bene_id, acc_number)
                    return bene_id
        except Exception as e:
            _logger.warning('Cashfree V1 beneficiary search error: %s', e)
        return None

    def _cashfree_delete_beneficiary(self, config, beneficiary_id):
        """Delete a beneficiary from Cashfree by ID (best-effort)."""
        try:
            del_url = '{}/beneficiary/{}'.format(config['base_url'], beneficiary_id)
            resp = requests.delete(del_url, headers=self._cashfree_headers(config), timeout=15)
            _logger.info('Cashfree DELETE beneficiary %s: status=%s', beneficiary_id, resp.status_code)
            return resp.status_code in (200, 201, 204)
        except Exception as e:
            _logger.warning('Cashfree: Error deleting beneficiary %s: %s', beneficiary_id, e)
            return False

    def _cashfree_create_beneficiary(self, config):
        employee = self.employee_id
        bank_account = employee.bank_account_id
        if not bank_account:
            raise UserError(_('Employee "%s" does not have a bank account configured.') % employee.name)

        # ── PRIORITY: Use stored beneficiary ID if already set on the bank account ──
        # This handles cases where the beneficiary was registered in Cashfree under a
        # custom/manual ID (e.g. SURAJBACHLE_AZIMPREMJI) and the user has saved it.
        stored_bene_id = (bank_account.cashfree_beneficiary_id or '').strip()
        if stored_bene_id:
            _logger.info('Cashfree: Using stored beneficiary ID "%s" from bank account.', stored_bene_id)
            return stored_bene_id

        beneficiary_id = 'EMP_{}'.format(employee.id)
        acc_number = re.sub(r'[^a-zA-Z0-9]', '', bank_account.acc_number or '')
        ifsc = (bank_account.bank_id.bic or '').strip().upper()

        if not acc_number or not ifsc:
            raise UserError(_('Bank account number or IFSC missing for employee "%s".') % employee.name)

        safe_name = re.sub(r'[^A-Za-z\s]', '', employee.name).strip()[:100] or 'Employee'
        phone_digits = "".join(filter(str.isdigit, employee.work_phone or employee.mobile_phone or '9999999999'))
        if len(phone_digits) < 8 or len(phone_digits) > 12:
            phone_digits = '9999999999'

        email = employee.work_email or 'sample@cashfree.com'
        if not email or '@' not in email or '.' not in email:
            email = 'sample@cashfree.com'

        # ── Step 1: Check if our desired beneficiary_id already exists ──
        exists, _data = self._cashfree_beneficiary_exists(config, beneficiary_id)
        if exists:
            _logger.info('Cashfree: Beneficiary %s already exists, reusing.', beneficiary_id)
            return beneficiary_id

        payload = {
            'beneficiary_id': beneficiary_id,
            'beneficiary_name': safe_name,
            'beneficiary_instrument_details': {'bank_account_number': acc_number, 'bank_ifsc': ifsc},
            'beneficiary_contact_details': {'beneficiary_email': email, 'beneficiary_phone': phone_digits},
        }

        # ── Step 2: Try to create the beneficiary ──
        try:
            resp = requests.post('{}/beneficiary'.format(config['base_url']), headers=self._cashfree_headers(config), json=payload, timeout=15)
            resp_data = resp.json()
        except Exception as e:
            raise UserError(_('Cashfree API error: %s') % str(e))

        _logger.info('Cashfree create beneficiary response [%s]: %s', resp.status_code, resp_data)

        if resp.status_code in (200, 201):
            _logger.info('Cashfree: Beneficiary %s created successfully.', beneficiary_id)
            bank_account.sudo().write({'cashfree_beneficiary_id': beneficiary_id})
            return beneficiary_id

        # ── Step 3: Handle conflict ──
        if resp.status_code == 409 or 'already exist' in str(resp_data).lower():
            resp_msg = str(resp_data).lower()

            # Case A: Our beneficiary_id was just created by a race or GET was stale
            exists2, _data = self._cashfree_beneficiary_exists(config, beneficiary_id)
            if exists2:
                return beneficiary_id

            # Case B: The bank account is registered under a DIFFERENT beneficiary_id in Cashfree
            # ("bank_account_number and bank_ifsc already exists" — different ID conflict)
            if 'bank_account' in resp_msg or 'bank_ifsc' in resp_msg or 'ifsc' in resp_msg:
                _logger.warning(
                    'Cashfree: Bank account %s/%s already registered under a different beneficiary ID. Searching...',
                    acc_number, ifsc
                )
                # Try to find the existing beneficiary by account
                found_id = self._cashfree_find_beneficiary_by_account(config, acc_number, ifsc)
                if found_id:
                    _logger.info('Cashfree: Found existing beneficiary ID %s for this bank account. Reusing.', found_id)
                    bank_account.sudo().write({'cashfree_beneficiary_id': found_id})
                    return found_id

                # Could not find it via search — try to delete the conflicting record and recreate
                # We need to find the conflicting beneficiary ID first
                # As last resort: use a deterministic ID based on account number
                fallback_id = 'ACC_{}'.format(acc_number[-8:] if len(acc_number) >= 8 else acc_number)
                _logger.warning('Cashfree: Could not find existing beneficiary by search. Trying fallback ID: %s', fallback_id)

                # Check if fallback_id exists
                exists_fb, _data = self._cashfree_beneficiary_exists(config, fallback_id)
                if exists_fb:
                    return fallback_id

                payload['beneficiary_id'] = fallback_id
                try:
                    resp3 = requests.post('{}/beneficiary'.format(config['base_url']), headers=self._cashfree_headers(config), json=payload, timeout=15)
                    resp3_data = resp3.json()
                except Exception as e:
                    raise UserError(_('Cashfree API error on fallback create: %s') % str(e))

                _logger.info('Cashfree fallback create response [%s]: %s', resp3.status_code, resp3_data)

                if resp3.status_code in (200, 201):
                    return fallback_id
                if resp3.status_code == 409 or 'already exist' in str(resp3_data).lower():
                    exists_fb2, _data = self._cashfree_beneficiary_exists(config, fallback_id)
                    if exists_fb2:
                        return fallback_id

                # Final fallback: the bank account truly exists under some unknown ID in Cashfree
                # We cannot proceed without knowing it
                raise UserError(_(
                    "This employee's bank account (%s / %s) is already registered in Cashfree "
                    "under a different beneficiary ID that could not be found automatically.\n\n"
                    "To fix this:\n"
                    "1. Log into the Cashfree Payouts dashboard and find the beneficiary with this bank account.\n"
                    "2. Copy its Beneficiary ID (e.g. SURAJBACHLE_AZIMPREMJI).\n"
                    "3. In Odoo, go to the Employee → Private Information → Save Bank Account → "
                    "set the 'Cashfree Beneficiary ID' field with that value.\n"
                    "4. Then retry the payout."
                ) % (acc_number, ifsc))

            # Case C: Pure beneficiary_id conflict (different bank account, same ID)
            # Extremely unlikely since we use EMP_{employee.id}
            error_msg = resp_data.get('message', resp.text)
            raise UserError(_('Failed to create beneficiary (ID conflict): %s') % error_msg)

        error_msg = resp_data.get('message', resp.text)
        raise UserError(_('Failed to create beneficiary: %s') % error_msg)

    def _cashfree_initiate_transfer(self, config, beneficiary_id):
        reference = 'CEXP-{}-{}'.format(self.id, uuid.uuid4().hex[:8].upper())
        safe_remarks = re.sub(r'[^a-zA-Z0-9\s]', '', 'Expense {}'.format(self.name))[:70]

        payload = {
            'transfer_id': reference,
            'transfer_amount': self.total_amount,
            'transfer_currency': 'INR',
            'beneficiary_details': {'beneficiary_id': beneficiary_id},
            'transfer_remarks': safe_remarks,
        }

        try:
            resp = requests.post('{}/transfers'.format(config['base_url']), headers=self._cashfree_headers(config), json=payload, timeout=15)
            resp_data = resp.json()
        except Exception as e:
            raise UserError(_('Cashfree API error: %s') % str(e))

        if resp.status_code in (200, 201):
            return reference, resp_data.get('transfer_id') or resp_data.get('cf_transfer_id', '')
        raise UserError(_('Transfer failed: %s') % resp_data.get('message', resp.text))

    def action_pay_cashfree(self):
        for record in self:
            if not record.is_current_user_manager:
                raise UserError(_('Only managers can initiate Cashfree payouts.'))
            if record.total_amount <= 0:
                raise UserError(_('Total amount must be greater than zero.'))
            
            config = record._get_cashfree_config()
            beneficiary_id = record._cashfree_create_beneficiary(config)
            ref, cf_id = record._cashfree_initiate_transfer(config, beneficiary_id)
            
            record.transfer_id = ref
            if cf_id:
                record.cf_transfer_id = cf_id
            
            record.state = 'paid'
            # Start background thread to check transfer status after 10 seconds and automatically send receipt
            record._schedule_check_status_and_send_receipt()
            
            record.message_post(body=Markup(_(
                '✅ Cashfree payout initiated successfully.<br/>'
                '<b>Reference:</b> %s<br/>'
                '<b>Employee:</b> %s<br/>'
                '<b>Amount:</b> ₹%s'
            )) % (ref, record.employee_id.name, record.total_amount))

    def _cashfree_remove_beneficiary(self, config, beneficiary_id):
        """Remove a payee from Cashfree. Tries the documented query-string form
        first, then the path form. Returns True when Cashfree accepted it."""
        headers = self._cashfree_headers(config)
        for url, params in (
            ('{}/beneficiary'.format(config['base_url']), {'beneficiary_id': beneficiary_id}),
            ('{}/beneficiary/{}'.format(config['base_url'], beneficiary_id), None),
        ):
            try:
                resp = requests.delete(url, headers=headers, params=params, timeout=15)
            except Exception as e:
                _logger.warning('Cashfree: error removing beneficiary %s: %s', beneficiary_id, e)
                continue
            _logger.info('Cashfree remove beneficiary %s: status=%s', beneficiary_id, resp.status_code)
            if resp.status_code in (200, 201, 204):
                return True
        return False

    def _cashfree_register_beneficiary(self, config, beneficiary_id):
        """Register this employee's bank account in Cashfree under ``beneficiary_id``."""
        employee = self.employee_id
        bank_account = employee.bank_account_id
        acc_number = re.sub(r'[^a-zA-Z0-9]', '', bank_account.acc_number or '')
        ifsc = (bank_account.bank_id.bic or '').strip().upper()
        if not acc_number or not ifsc:
            raise UserError(_('Bank account number or IFSC missing for employee "%s".') % employee.name)
        phone_digits = "".join(filter(str.isdigit, employee.work_phone or employee.mobile_phone or '9999999999'))
        if len(phone_digits) < 8 or len(phone_digits) > 12:
            phone_digits = '9999999999'
        email = employee.work_email or 'sample@cashfree.com'
        if '@' not in email or '.' not in email:
            email = 'sample@cashfree.com'
        payload = {
            'beneficiary_id': beneficiary_id,
            'beneficiary_name': re.sub(r'[^A-Za-z\s]', '', employee.name).strip()[:100] or 'Employee',
            'beneficiary_instrument_details': {'bank_account_number': acc_number, 'bank_ifsc': ifsc},
            'beneficiary_contact_details': {'beneficiary_email': email, 'beneficiary_phone': phone_digits},
        }
        try:
            resp = requests.post('{}/beneficiary'.format(config['base_url']),
                                 headers=self._cashfree_headers(config), json=payload, timeout=15)
            data = resp.json()
        except Exception as e:
            raise UserError(_('Cashfree API error: %s') % str(e))
        if resp.status_code not in (200, 201):
            raise UserError(_(
                'Could not register the payee again: %s\n\n'
                'If Cashfree says the account already exists, remove the old payee for this employee '
                'in the Cashfree Payouts dashboard and press Retry Payout again.'
            ) % data.get('message', resp.text))

    def action_retry_payout(self):
        """Retry a failed payout with a freshly registered payee.

        A payout can fail with BENE_NOT_REGISTERED when the payee saved in Cashfree
        was rejected by the bank. Paying again with the same payee fails the same
        way, so the payee is removed, registered again under a new ID and the
        payment is sent to that.
        """
        self.ensure_one()
        if not self.is_current_user_manager:
            raise UserError(_('Only managers can retry Cashfree payouts.'))
        if self.state != 'failed':
            raise UserError(_('Only a failed payout can be retried.'))
        if self.total_amount <= 0:
            raise UserError(_('Total amount must be greater than zero.'))
        bank_account = self.employee_id.bank_account_id
        if not bank_account:
            raise UserError(_('Employee "%s" does not have a bank account configured.') % self.employee_id.name)

        config = self._get_cashfree_config()
        old_id = (bank_account.cashfree_beneficiary_id or '').strip()
        if old_id:
            self._cashfree_remove_beneficiary(config, old_id)
            bank_account.sudo().write({'cashfree_beneficiary_id': False})
        new_id = 'EMP_{}_{}'.format(self.employee_id.id, uuid.uuid4().hex[:6].upper())
        try:
            self._cashfree_register_beneficiary(config, new_id)
        except UserError as err:
            # Do not raise: that would roll back clearing the old payee id and the
            # bank account would keep pointing at a payee Cashfree no longer has.
            self.message_post(body=Markup(_('⚠️ Retry Payout stopped: %s')) % err.args[0])
            return {
                'type': 'ir.actions.client',
                'tag': 'display_notification',
                'params': {'title': _('Retry Payout stopped'), 'message': err.args[0],
                           'type': 'danger', 'sticky': True},
            }
        bank_account.sudo().write({'cashfree_beneficiary_id': new_id})

        ref, cf_id = self._cashfree_initiate_transfer(config, new_id)
        self.write({
            'transfer_id': ref,
            'cf_transfer_id': cf_id or False,
            'state': 'paid',
            'payout_status': False,
            'payout_status_code': False,
            'payout_description': False,
            'payout_utr': False,
        })
        self._schedule_check_status_and_send_receipt()
        self.message_post(body=Markup(_(
            '🔁 Payout retried with a new payee.<br/>'
            '<b>Old payee:</b> %s<br/><b>New payee:</b> %s<br/>'
            '<b>Reference:</b> %s<br/><b>Amount:</b> ₹%s'
        )) % (old_id or '-', new_id, ref, self.total_amount))

    def _schedule_check_status_and_send_receipt(self):
        self.ensure_one()
        import threading
        import time

        def delayed_check_and_send():
            time.sleep(10)
            with self.pool.cursor() as new_cr:
                try:
                    new_env = api.Environment(new_cr, self.env.uid, self.env.context)
                    expense = new_env['custom.new.expense'].browse(self.id)
                    
                    try:
                        expense.action_check_transfer_status()
                    except Exception as status_err:
                        _logger.error("Error checking transfer status in background for expense %s: %s", expense.name, status_err)
                    
                    if expense.payout_status == 'SUCCESS':
                        try:
                            expense.action_send_receipt()
                        except Exception as send_err:
                            _logger.error("Error sending receipt automatically in background for expense %s: %s", expense.name, send_err)
                    else:
                        _logger.warning("Payout status for expense %s is %s, not sending receipt automatically.", expense.name, expense.payout_status)
                        
                    new_cr.commit()
                except Exception as e:
                    _logger.error("Error in background delayed check and send for expense %s: %s", self.name, e)
                    new_cr.rollback()

        thread = threading.Thread(target=delayed_check_and_send)
        thread.daemon = True
        thread.start()
        _logger.info("Scheduled Check Transfer Status and Send Receipt for expense %s (will run in 10 seconds)", self.name)

    def action_check_transfer_status(self):
        for record in self:
            if not record.transfer_id and not record.cf_transfer_id:
                raise UserError(_('No transfer has been initiated for this expense.'))
            
            config = record._get_cashfree_config()
            url = f"{config['base_url']}/transfers"
            headers = record._cashfree_headers(config)
            
            params = {}
            if record.transfer_id:
                params['transfer_id'] = record.transfer_id
            elif record.cf_transfer_id:
                params['cf_transfer_id'] = record.cf_transfer_id
                
            try:
                response = requests.get(url, headers=headers, params=params, timeout=15)
                data = response.json()
            except Exception as e:
                raise UserError(_('Cashfree API error: %s') % str(e))
                
            if response.status_code == 200:
                status = data.get('status')
                record.payout_status = status
                record.payout_status_code = data.get('status_code')
                record.payout_description = data.get('status_description')
                record.payout_utr = data.get('transfer_utr')
                if data.get('cf_transfer_id'):
                    record.cf_transfer_id = data.get('cf_transfer_id')
                
                if status in ('FAILED', 'REVERSED'):
                    record.state = 'failed'
                elif status == 'SUCCESS':
                    record.state = 'paid'
            else:
                raise UserError(_('Failed to fetch transfer status: %s') % data.get('message', response.text))

    def action_send_receipt(self):
        self.ensure_one()
        if not self.employee_id.work_email:
            raise UserError(_("The employee '%s' does not have a work email configured. Please set a work email on the employee profile first.") % self.employee_id.name)
        
        # Render the PDF receipt report
        report_ref = 'custom_new_expenses.action_report_payment_receipt'
        pdf_content, report_format = self.env['ir.actions.report']._render_qweb_pdf(report_ref, self.ids)
        
        # Encode the PDF as base64 for Odoo attachment
        encoded_pdf = base64.b64encode(pdf_content)
        
        # Create an attachment for the email
        attachment = self.env['ir.attachment'].create({
            'name': _('Payment_Receipt_%s.pdf') % self.name,
            'type': 'binary',
            'datas': encoded_pdf,
            'res_model': self._name,
            'res_id': self.id,
            'mimetype': 'application/pdf',
        })
        
        # Compose the email
        mail_server = self.env['ir.mail_server'].sudo().search([('name', '=', 'Expenses')], limit=1)
        mail_values = {
            'subject': _('Payment Receipt: %s') % self.name,
            'body_html': _(
                '<p>Dear %s,</p>'
                '<p>We are pleased to inform you that your expense reimbursement for "<strong>%s</strong>" has been processed successfully.</p>'
                '<p>Please find the attached payment receipt for your reference.</p>'
                '<p>Best regards,<br/>Accounts Department</p>'
            ) % (self.employee_id.name, self.name),
            'email_to': self.employee_id.work_email,
            'email_from': 'expenses@annapurnatravels.co.in',
            'mail_server_id': mail_server.id if mail_server else False,
            'attachment_ids': [(6, 0, [attachment.id])],
        }
        
        # Create and send the mail
        mail = self.env['mail.mail'].create(mail_values)
        mail.send()
        
        # Post to Chatter log for auditing
        self.message_post(
            body=_("Payment receipt PDF generated and sent to employee %s (%s).") % (self.employee_id.name, self.employee_id.work_email),
            attachment_ids=[attachment.id]
        )
        
        # Return success notification
        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': _('Receipt Sent ✅'),
                'message': _('Payment receipt has been successfully sent to %s.') % self.employee_id.work_email,
                'type': 'success',
                'sticky': False,
            }
        }

    def action_verify_bank_account(self):
        """
        Verify employee bank account via Cashfree from the custom expense form.
        Delegates to res.partner.bank._do_cashfree_verify().
        """
        self.ensure_one()
        if not self.is_current_user_manager:
            raise UserError(_('Only managers can verify bank accounts.'))
        employee = self.employee_id
        bank_account = employee.bank_account_id

        if not bank_account:
            raise UserError(_(
                'Employee "%s" has no bank account configured.\n'
                'Add one under Employee \u2192 Private Information \u2192 Private Banking.'
            ) % employee.name)

        if bank_account.cashfree_bank_verified == 'verified':
            return {
                'type': 'ir.actions.client',
                'tag': 'display_notification',
                'params': {
                    'title': _('Already Verified'),
                    'message': _(
                        'Bank account for %s is already verified (Holder: %s).'
                    ) % (employee.name, bank_account.cashfree_verified_name or 'N/A'),
                    'type': 'success',
                    'sticky': False,
                },
            }

        result_data = bank_account._do_cashfree_verify()

        acc_number = re.sub(r'[^a-zA-Z0-9]', '', bank_account.acc_number or '')
        ifsc = (bank_account.bank_id.bic or '').strip().upper()
        name_at_bank = result_data.get('name_at_bank', '')

        if result_data['success']:
            self.message_post(body=Markup(_(
                '<b>Bank Account Verified!</b><br/>'
                'Employee: %s | Account: %s | IFSC: %s | Name at bank: %s'
            )) % (employee.name, acc_number, ifsc, name_at_bank or 'N/A'))
            return {
                'type': 'ir.actions.client',
                'tag': 'display_notification',
                'params': {
                    'title': _('Bank Account Verified \u2705'),
                    'message': _('Holder: %s | Acct: %s | IFSC: %s') % (
                        name_at_bank or 'N/A', acc_number, ifsc),
                    'type': 'success',
                    'sticky': False,
                },
            }
        else:
            reason = result_data.get('message', 'Verification failed.')
            self.message_post(body=Markup(_(
                '<b>Bank Verification Failed!</b><br/>'
                'Employee: %s | Account: %s | IFSC: %s | Reason: %s'
            )) % (employee.name, acc_number, ifsc, reason))
            return {
                'type': 'ir.actions.client',
                'tag': 'display_notification',
                'params': {
                    'title': _('Verification Failed \u274c'),
                    'message': reason,
                    'type': 'danger',
                    'sticky': True,
                },
            }

    @api.depends('employee_id')
    def _compute_manager_id(self):
        for record in self:
            if record.employee_id:
                record.manager_id = record.employee_id.parent_id
            else:
                record.manager_id = False

    def _compute_is_current_user_manager(self):
        is_manager_group = self.env.user.has_group('hr_expense.group_hr_expense_manager')
        for record in self:
            if record.employee_id.user_id == self.env.user:
                record.is_current_user_manager = False
            elif is_manager_group:
                record.is_current_user_manager = True
            elif record.employee_id and hasattr(record.employee_id, 'manager_ids') and record.employee_id.manager_ids:
                manager_users = record.employee_id.manager_ids.mapped('user_id')
                record.is_current_user_manager = self.env.user in manager_users
            elif record.manager_id and record.manager_id.user_id:
                record.is_current_user_manager = record.manager_id.user_id == self.env.user
            else:
                record.is_current_user_manager = False

    def _compute_available_balance(self):
        for record in self:
            if record.state == 'approved':
                record.available_balance = record._get_cashfree_balance()
            else:
                record.available_balance = 0.0

    def _get_cashfree_balance(self):
        ICP = self.env['ir.config_parameter'].sudo()
        client_id = ICP.get_param('cashfree_payout.client_id', '')
        client_secret = ICP.get_param('cashfree_payout.client_secret', '')
        environment = ICP.get_param('cashfree_payout.environment', 'sandbox')

        if not client_id or not client_secret:
            return 0.0

        if environment == 'production':
            base_url = "https://payout-api.cashfree.com"
        else:
            base_url = "https://payout-gamma.cashfree.com"

        try:
            auth_url = f"{base_url}/payout/v1/authorize"
            auth_headers = {
                "X-Client-Id": client_id,
                "X-Client-Secret": client_secret,
                "Content-Type": "application/json"
            }
            auth_response = requests.post(auth_url, headers=auth_headers, timeout=10)
            auth_data = auth_response.json()
            
            if auth_data.get("status") == "SUCCESS":
                token = auth_data["data"]["token"]
                balance_url = f"{base_url}/payout/v1/getBalance"
                headers = {
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json"
                }
                response = requests.get(balance_url, headers=headers, timeout=10)
                res_data = response.json()
                if res_data.get("status") == "SUCCESS":
                    return float(res_data["data"]["availableBalance"])
        except Exception as e:
            import logging
            _logger = logging.getLogger(__name__)
            _logger.error("Error fetching Cashfree balance: %s", e)
        return 0.0

    def action_get_balance(self):
        # Dummy action just to allow the smart button to be clickable if desired
        return True

    @api.depends('expense_line_ids.subtotal', 'expense_line_ids.approval_status')
    def _compute_total_amount(self):
        for record in self:
            record.total_amount = sum(record.expense_line_ids.filtered(lambda l: l.approval_status != 'reject').mapped('subtotal'))

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for record in records:
            record._send_manager_creation_notification()
        return records

    def write(self, vals):
        for record in self:
            if record.state in ('approved', 'paid', 'failed', 'rejected'):
                critical_fields = {'name', 'category_id', 'expense_date', 'employee_id', 'expense_line_ids'}
                if any(k in critical_fields for k in vals.keys()):
                    raise UserError(_("You cannot modify the details or lines of an expense once it has been approved, paid, failed, or rejected."))
        return super().write(vals)

    def unlink(self):
        for record in self:
            if record.state in ('approved', 'paid', 'failed', 'rejected'):
                raise UserError(_("You cannot delete an expense that has been approved, paid, failed, or rejected."))
        return super().unlink()

    def _send_manager_creation_notification(self):
        for record in self:
            manager = record.manager_id
            if not manager:
                continue
            
            email_to = manager.work_email or (manager.user_id and manager.user_id.email)
            if not email_to:
                continue
                
            subject = _("New Expense Created: %s") % record.name
            body_html = _(
                "<p>Hello %s,</p>"
                "<p>A new expense has been created by <b>%s</b> and is awaiting submission/approval.</p>"
                "<ul>"
                "  <li><b>Expense Name:</b> %s</li>"
                "  <li><b>Date:</b> %s</li>"
                "  <li><b>Total Amount:</b> %s %s</li>"
                "</ul>"
                "<p>Please log in to the Odoo system to review it.</p>"
                "<p>Thank you.</p>"
            ) % (
                manager.name,
                record.employee_id.name or self.env.user.name,
                record.name,
                record.expense_date,
                record.total_amount,
                record.currency_id.name or ''
            )
            
            mail_server = self.env['ir.mail_server'].sudo().search([('name', '=', 'Expenses')], limit=1)
            mail_values = {
                'subject': subject,
                'body_html': body_html,
                'email_to': email_to,
                'email_from': 'expenses@annapurnatravels.co.in',
                'mail_server_id': mail_server.id if mail_server else False,
            }
            try:
                self.env['mail.mail'].sudo().create(mail_values).send()
            except Exception as e:
                _logger.error("Failed to send expense creation email to manager: %s", e)

class CustomNewExpenseLine(models.Model):
    _name = 'custom.new.expense.line'
    _description = 'Custom New Expense Line'

    expense_id = fields.Many2one('custom.new.expense', string='Expense Reference', required=True, ondelete='cascade')
    expense_date = fields.Date(string='Expense Date', default=fields.Date.context_today)
    category_id = fields.Many2one('product.product', string='Category', domain=[('can_be_expensed', '=', True)])
    name = fields.Char(string='Description', required=True)
    subtotal = fields.Monetary(string='Subtotal', required=True)
    currency_id = fields.Many2one('res.currency', string='Currency', related='expense_id.currency_id')
    receipt = fields.Binary(string='Attach Receipt', attachment=True)
    receipt_name = fields.Char(string='Receipt Name')
    receipt_ids = fields.Many2many(
        'ir.attachment', 'custom_expense_line_receipt_rel', 'line_id', 'attachment_id',
        string='Attach Receipts')
    receipt_count = fields.Integer(string='Receipts', compute='_compute_receipt_count')
    approval_status = fields.Selection([
        ('approve', 'Approve'),
        ('reject', 'Reject')
    ], string='Approve/Reject', default='approve', required=True)
    rejection_reason = fields.Char(string='Reason')

    @api.depends('receipt', 'receipt_ids')
    def _compute_receipt_count(self):
        for line in self:
            line.receipt_count = len(line.receipt_ids) + (1 if line.receipt else 0)

    @api.constrains('receipt', 'receipt_ids')
    def _check_receipt_attached(self):
        for line in self:
            if not line.receipt and not line.receipt_ids:
                raise ValidationError(_("Please attach at least one receipt for line: %s") % line.name)

    def _link_receipts(self):
        """Attach uploaded receipts to the expense so everyone who can open it can read them."""
        for line in self:
            new = line.receipt_ids.filtered(lambda a: not a.res_id or a.res_model != 'custom.new.expense')
            if new:
                new.sudo().write({'res_model': 'custom.new.expense', 'res_id': line.expense_id.id})
                line.expense_id.message_post(
                    body=_("%s receipt(s) attached for line: %s") % (len(new), line.name),
                    attachment_ids=new.ids,
                )

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('expense_id'):
                expense = self.env['custom.new.expense'].browse(vals['expense_id'])
                if expense.state in ('approved', 'paid', 'failed', 'rejected'):
                    raise UserError(_("You cannot add lines to an expense that has been approved, paid, failed, or rejected."))
        lines = super().create(vals_list)
        for line in lines:
            if line.receipt:
                attachment = self.env['ir.attachment'].create({
                    'name': line.receipt_name or 'Receipt',
                    'type': 'binary',
                    'datas': line.receipt,
                    'res_model': 'custom.new.expense',
                    'res_id': line.expense_id.id,
                })
                line.expense_id.message_post(
                    body=_("Receipt attached for line: %s") % line.name,
                    attachment_ids=[attachment.id]
                )
        lines._check_receipt_attached()
        lines._link_receipts()
        return lines

    def write(self, vals):
        for line in self:
            if line.expense_id.state in ('approved', 'paid', 'failed', 'rejected'):
                raise UserError(_("You cannot edit lines of an expense that has been approved, paid, failed, or rejected."))
        res = super().write(vals)
        if 'receipt' in vals:
            for line in self:
                if line.receipt:
                    attachment = self.env['ir.attachment'].create({
                        'name': line.receipt_name or 'Receipt',
                        'type': 'binary',
                        'datas': line.receipt,
                        'res_model': 'custom.new.expense',
                        'res_id': line.expense_id.id,
                    })
                    line.expense_id.message_post(
                        body=_("Receipt updated for line: %s") % line.name,
                        attachment_ids=[attachment.id]
                    )
        if 'receipt_ids' in vals:
            self._link_receipts()
        return res

    def unlink(self):
        for line in self:
            if line.expense_id.state in ('approved', 'paid', 'failed', 'rejected'):
                raise UserError(_("You cannot delete lines of an expense that has been approved, paid, failed, or rejected."))
        return super().unlink()

class CustomNewExpenseRejectWizard(models.TransientModel):
    _name = 'custom.new.expense.reject.wizard'
    _description = 'Expense Reject Wizard'

    expense_id = fields.Many2one('custom.new.expense', string='Expense', required=True)
    reason = fields.Text(string='Reason for Rejection', required=True)

    def action_reject_expense(self):
        self.ensure_one()
        self.expense_id._check_not_own_expense()
        self.expense_id.write({'state': 'rejected'})
        self.expense_id.message_post(body=_("Expense rejected. Reason: %s") % self.reason)

class IrActionsReport(models.Model):
    _inherit = 'ir.actions.report'

    def _render_qweb_pdf(self, report_ref, res_ids=None, data=None):
        # Render the original PDF receipt
        pdf_content, report_format = super()._render_qweb_pdf(report_ref, res_ids=res_ids, data=data)
        
        # Check if the rendered report is our payment receipt
        report = self._get_report(report_ref)
        if report and report.report_name == 'custom_new_expenses.report_payment_receipt_template':
            try:
                merger = PdfFileMerger()
                merger.append(io.BytesIO(pdf_content), import_bookmarks=False)
                
                # Check for standard helper to decode Odoo base64 fields safely
                def safe_decode_binary(binary_data):
                    if not binary_data:
                        return b''
                    if isinstance(binary_data, str):
                        try:
                            return base64.b64decode(binary_data)
                        except Exception:
                            return binary_data.encode('utf-8')
                    if isinstance(binary_data, bytes):
                        # Raw binary check
                        if binary_data.startswith(b'%PDF') or binary_data.startswith(b'\xff\xd8') or binary_data.startswith(b'\x89PNG') or binary_data.startswith(b'RIFF'):
                            return binary_data
                        # Otherwise try base64 decode
                        try:
                            decoded = base64.b64decode(binary_data)
                            return decoded
                        except Exception:
                            return binary_data
                    return binary_data

                expenses = self.env['custom.new.expense'].browse(res_ids)
                has_attachments = False
                
                for expense in expenses:
                    for line in expense.expense_line_ids.filtered(lambda l: l.approval_status != 'reject'):
                        receipts = []
                        if line.receipt:
                            receipts.append((line.receipt, line.receipt_name))
                        for att in line.receipt_ids.sudo():
                            if att.datas:
                                receipts.append((att.datas, att.name))
                        for receipt_data, receipt_name in receipts:
                            receipt_bytes = safe_decode_binary(receipt_data)
                            if not receipt_bytes:
                                continue
                            
                            # If it is a PDF:
                            if receipt_bytes.startswith(b'%PDF'):
                                try:
                                    reader = PdfFileReader(io.BytesIO(receipt_bytes))
                                    merger.append(reader, import_bookmarks=False)
                                    has_attachments = True
                                except Exception as e:
                                    _logger.error("Failed to append PDF attachment in report: %s", e)
                        
                            # If it is an image:
                            elif receipt_bytes.startswith(b'\xff\xd8') or receipt_bytes.startswith(b'\x89PNG') or receipt_bytes.startswith(b'RIFF') or (receipt_name and any(receipt_name.lower().endswith(ext) for ext in ['.png', '.jpg', '.jpeg', '.gif', '.webp'])):
                                try:
                                    image = Image.open(io.BytesIO(receipt_bytes))
                                    if image.mode != 'RGB':
                                        image = image.convert('RGB')
                                    img_pdf_stream = io.BytesIO()
                                    image.save(img_pdf_stream, format='PDF')
                                    img_pdf_stream.seek(0)
                                    reader = PdfFileReader(img_pdf_stream)
                                    merger.append(reader, import_bookmarks=False)
                                    has_attachments = True
                                except Exception as e:
                                    _logger.error("Failed to append image attachment in report: %s", e)
                                
                if has_attachments:
                    merged_pdf_stream = io.BytesIO()
                    merger.write(merged_pdf_stream)
                    pdf_content = merged_pdf_stream.getvalue()
                    
            except Exception as e:
                _logger.error("Failed to merge attachments into PDF report: %s", e)
                
        return pdf_content, report_format
