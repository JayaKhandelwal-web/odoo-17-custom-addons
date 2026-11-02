import re

from odoo import api, fields, models
from odoo.exceptions import UserError

IFSC_RE = re.compile(r'^[A-Z]{4}0[A-Z0-9]{6}$')
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
PROVIDERS = ('kredpay', 'icici')


class KredilyBankAccount(models.Model):
    """Company-side payout bank (KredPay virtual account / ICICI corporate
    account). There is no live bank API behind it: money movement is a ledger
    kept in kredily.bank.statement, and the ICICI tab produces the bulk
    payment file the bank's portal accepts."""
    _name = 'kredily.bank.account'
    _description = 'Kredily Payout Bank Integration'

    provider = fields.Selection([('kredpay', 'KredPay'), ('icici', 'ICICI Bank')], required=True)
    enabled = fields.Boolean(default=True)
    account_title = fields.Char(default='KredPay Account')
    account_no = fields.Char()
    ifsc = fields.Char()
    admin_name = fields.Char()
    admin_email = fields.Char()
    admin_phone = fields.Char()
    corp_id = fields.Char()
    user_id_code = fields.Char()
    status = fields.Char(default='REGISTERED')
    last_refreshed = fields.Datetime()

    _sql_constraints = [('provider_uniq', 'unique(provider)', 'One configuration per provider.')]

    @api.model
    def _record(self, provider):
        if provider not in PROVIDERS:
            raise UserError('Unknown bank provider.')
        rec = self.sudo().search([('provider', '=', provider)], limit=1)
        if not rec:
            company = self.env.company
            rec = self.sudo().create({
                'provider': provider,
                'enabled': provider == 'kredpay',  # virtual account is auto-provisioned
                'account_title': 'KredPay Account' if provider == 'kredpay' else company.name,
                'account_no': 'KREDLY%06d' % company.id if provider == 'kredpay' else '',
                'ifsc': 'ICIC0000106' if provider == 'kredpay' else '',
                'status': 'REGISTERED' if provider == 'kredpay' else 'NOT REGISTERED',
            })
        return rec

    def _balance(self):
        self.ensure_one()
        self.env['kredily.bank.statement'].flush_model()
        self.env.cr.execute(
            "SELECT COALESCE(SUM(COALESCE(credit, 0) - COALESCE(debit, 0)), 0) FROM kredily_bank_statement WHERE provider=%s",
            (self.provider,))
        return round(self.env.cr.fetchone()[0], 2)

    def _as_dict(self):
        self.ensure_one()
        return {
            'provider': self.provider, 'enabled': self.enabled, 'status': self.status,
            'account_title': self.account_title or '', 'account_no': self.account_no or '',
            'ifsc': self.ifsc or '', 'admin_name': self.admin_name or '',
            'admin_email': self.admin_email or '', 'admin_phone': self.admin_phone or '',
            'corp_id': self.corp_id or '', 'user_id_code': self.user_id_code or '',
            'balance': self._balance(),
            'last_refreshed': fields.Datetime.to_string(self.last_refreshed) if self.last_refreshed else '',
        }

    @api.model
    def get_config(self):
        return {p: self._record(p)._as_dict() for p in PROVIDERS}

    @api.model
    def save_config(self, provider, vals):
        rec = self._record(provider)
        allowed = {'account_title', 'account_no', 'ifsc', 'admin_name', 'admin_email',
                   'admin_phone', 'corp_id', 'user_id_code'}
        write = {k: ((v or '').strip() or False) for k, v in (vals or {}).items() if k in allowed}
        ifsc = (write.get('ifsc') or '').upper()
        if ifsc:
            if not IFSC_RE.match(ifsc):
                raise UserError('IFSC must look like ICIC0000106 (4 letters, 0, 6 characters).')
            write['ifsc'] = ifsc
        email = write.get('admin_email')
        if email and not EMAIL_RE.match(email):
            raise UserError('Enter a valid admin email.')
        phone = write.get('admin_phone')
        if phone and not re.match(r'^\d{10}$', re.sub(r'\D', '', phone)[-10:]):
            raise UserError('Admin phone must be a 10 digit number.')
        corp = write.get('corp_id', rec.corp_id)
        if provider == 'icici':
            if corp and not re.match(r'^\d{6,12}$', corp):
                raise UserError('ICICI Corp ID must be 6-12 digits.')
            if corp and write.get('user_id_code', rec.user_id_code):
                write['status'] = 'REGISTERED'
        else:
            write['status'] = 'REGISTERED'
        rec.write(write)
        self.env['kredily.compliance.audit.log'].record('Bank Integration Update', 1)
        return rec._as_dict()

    @api.model
    def set_enabled(self, provider, enabled):
        rec = self._record(provider)
        if enabled and rec.status != 'REGISTERED':
            raise UserError('Complete the setup details before enabling %s.' % provider.upper())
        rec.enabled = bool(enabled)
        self.env['kredily.compliance.audit.log'].record(
            'Bank Integration %s' % ('Enabled' if enabled else 'Disabled'), 1)
        return rec._as_dict()

    @api.model
    def refresh_status(self, provider):
        rec = self._record(provider)
        rec.last_refreshed = fields.Datetime.now()
        return rec._as_dict()

    @api.model
    def add_funds(self, amount, note=''):
        try:
            amount = float(amount or 0)
        except (TypeError, ValueError):
            amount = 0
        if amount <= 0:
            raise UserError('Enter an amount greater than zero.')
        rec = self._record('kredpay')
        if not rec.enabled:
            raise UserError('Enable KredPay before adding funds.')
        self.env['kredily.bank.statement'].sudo().create({
            'provider': 'kredpay', 'description': note or 'Funds added', 'entry_type': 'Credit',
            'credit': amount})
        return rec._as_dict()

    @api.model
    def debit_payout(self, provider, amount, description, check_balance=True):
        """Debit a salary payout from the virtual account. Raises when the
        integration is off or the balance would go negative."""
        rec = self._record(provider)
        if not rec.enabled:
            raise UserError('%s is not enabled. Enable it under Bank Integration.' % provider.upper())
        if check_balance and rec._balance() < amount:
            raise UserError('Insufficient %s balance (available %.2f, needed %.2f).'
                            % (provider.upper(), rec._balance(), amount))
        self.env['kredily.bank.statement'].sudo().create({
            'provider': provider, 'description': description, 'entry_type': 'Payout',
            'debit': amount})

    @api.model
    def credit_payout(self, provider, amount, description):
        """Give a payout back (it was marked Failed/Unpaid after being Paid)."""
        self._record(provider)
        self.env['kredily.bank.statement'].sudo().create({
            'provider': provider, 'description': description, 'entry_type': 'Reversal',
            'credit': amount})

    @api.model
    def statement(self, provider, search='', limit=20, offset=0):
        domain = [('provider', '=', provider)]
        if search:
            domain.append(('description', 'ilike', search))
        Stmt = self.env['kredily.bank.statement'].sudo()
        total = Stmt.search_count(domain)
        rows = Stmt.search(domain, order='id desc', limit=int(limit), offset=int(offset))
        return {'total': total, 'balance': self._record(provider)._balance(), 'rows': [{
            'id': r.id, 'date': fields.Datetime.to_string(r.create_date)[:16],
            'description': r.description or '', 'type': r.entry_type or '',
            'credit': r.credit, 'debit': r.debit} for r in rows]}


class KredilyBankStatement(models.Model):
    _name = 'kredily.bank.statement'
    _description = 'Kredily Payout Bank Ledger'
    _order = 'id desc'

    provider = fields.Selection([('kredpay', 'KredPay'), ('icici', 'ICICI Bank')], required=True, index=True)
    description = fields.Char()
    entry_type = fields.Char()
    credit = fields.Float(default=0.0)
    debit = fields.Float(default=0.0)
