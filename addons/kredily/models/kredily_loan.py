from datetime import date

from dateutil.relativedelta import relativedelta

from odoo import models, fields, api
from odoo.exceptions import UserError


class KredilyLoanProduct(models.Model):
    """What an employee can borrow, on what terms (Kredily: Loans & Advances > Products)."""
    _name = 'kredily.loan.product'
    _description = 'Kredily Loan Product'
    _order = 'name'

    name = fields.Char(string='Product', required=True)
    max_amount = fields.Float(string='Maximum Amount', default=0.0)
    annual_rate = fields.Float(string='Interest Rate (% p.a.)', default=0.0)
    max_tenure_months = fields.Integer(string='Maximum Tenure (months)', default=12)
    min_tenure_to_qualify = fields.Integer(string='Minimum Service (months)', default=0,
                                           help='How long someone must have worked here before borrowing.')
    active = fields.Boolean(default=True)


class KredilyLoan(models.Model):
    _name = 'kredily.loan'
    _description = 'Kredily Employee Loan'
    _order = 'id desc'

    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade', index=True)
    product_id = fields.Many2one('kredily.loan.product', string='Product', ondelete='set null')
    principal = fields.Float(string='Amount', required=True)
    annual_rate = fields.Float(string='Interest Rate (% p.a.)', default=0.0)
    tenure_months = fields.Integer(string='Tenure (months)', required=True, default=12)
    start_month = fields.Date(string='First EMI Month', required=True)
    emi = fields.Float(string='EMI', compute='_compute_emi', store=True)
    state = fields.Selection([('active', 'Active'), ('closed', 'Closed')], default='active', index=True)
    line_ids = fields.One2many('kredily.loan.line', 'loan_id', string='Schedule')
    outstanding = fields.Float(string='Outstanding', compute='_compute_outstanding')

    @api.constrains('principal', 'tenure_months', 'product_id', 'employee_id')
    def _check_product_limits(self):
        for loan in self:
            product = loan.product_id
            if not product:
                continue
            if loan.principal <= 0 or loan.tenure_months <= 0:
                raise UserError('Amount and tenure must be greater than zero.')
            if product.max_amount and loan.principal > product.max_amount:
                raise UserError('Amount is above the maximum for %s (%s).' % (product.name, product.max_amount))
            if product.max_tenure_months and loan.tenure_months > product.max_tenure_months:
                raise UserError('Tenure is above the maximum for %s (%s months).'
                                % (product.name, product.max_tenure_months))
            if product.min_tenure_to_qualify and loan.employee_id.kredily_date_of_joining:
                months = (fields.Date.today() - loan.employee_id.kredily_date_of_joining).days // 30
                if months < product.min_tenure_to_qualify:
                    raise UserError('%s needs %s months of service before borrowing.'
                                    % (loan.employee_id.name, product.min_tenure_to_qualify))

    @api.depends('principal', 'annual_rate', 'tenure_months')
    def _compute_emi(self):
        for loan in self:
            loan.emi = loan._calc_emi(loan.principal, loan.annual_rate, loan.tenure_months)

    @api.depends('line_ids.state', 'line_ids.principal_part')
    def _compute_outstanding(self):
        for loan in self:
            paid = sum(loan.line_ids.filtered(lambda l: l.state == 'recovered').mapped('principal_part'))
            loan.outstanding = round(max(loan.principal - paid, 0.0), 2)

    @staticmethod
    def _calc_emi(principal, annual_rate, months):
        if not principal or not months:
            return 0.0
        r = (annual_rate or 0.0) / 12.0 / 100.0
        if not r:
            return round(principal / months, 2)
        factor = (1 + r) ** months
        return round(principal * r * factor / (factor - 1), 2)

    @api.model_create_multi
    def create(self, vals_list):
        loans = super().create(vals_list)
        for loan in loans:
            if loan.name == 'New':
                loan.name = 'LN-%05d' % loan.id
            loan._build_schedule()
        return loans

    def _build_schedule(self):
        """One line per monthly EMI, reducing-balance interest, last line clears the rest."""
        self.ensure_one()
        self.line_ids.unlink()
        if not (self.principal and self.tenure_months and self.start_month):
            return
        r = (self.annual_rate or 0.0) / 12.0 / 100.0
        balance = self.principal
        emi = self.emi
        start = self.start_month.replace(day=1)
        for i in range(1, self.tenure_months + 1):
            interest = round(balance * r, 2)
            principal_part = round(emi - interest, 2) if i < self.tenure_months else round(balance, 2)
            payment = round(principal_part + interest, 2) if i == self.tenure_months else emi
            balance = round(balance - principal_part, 2)
            self.env['kredily.loan.line'].create({
                'loan_id': self.id,
                'period': start + relativedelta(months=i - 1),
                'emi': payment,
                'interest_part': interest,
                'principal_part': principal_part,
                'state': 'scheduled',
            })

    @api.model
    def emi_due(self, employee, period_start):
        """Scheduled EMIs for this employee in the payroll month. Returns (amount, lines)."""
        if not employee:
            return 0.0, self.env['kredily.loan.line']
        lines = self.env['kredily.loan.line'].search([
            ('loan_id.employee_id', '=', employee.id),
            ('loan_id.state', '=', 'active'),
            ('period', '=', period_start.replace(day=1)),
            ('state', '=', 'scheduled'),
        ])
        return round(sum(lines.mapped('emi')), 2), lines

    @api.model
    def set_period_recovered(self, period_start, employee_ids, recovered):
        """Mark this month's EMIs recovered (payroll completed) or scheduled again (payroll reverted)."""
        lines = self.env['kredily.loan.line'].search([
            ('loan_id.employee_id', 'in', employee_ids),
            ('period', '=', period_start.replace(day=1)),
            ('state', '=', 'recovered' if not recovered else 'scheduled'),
        ])
        lines.write({'state': 'recovered' if recovered else 'scheduled'})
        for loan in lines.mapped('loan_id'):
            if loan.line_ids and all(l.state == 'recovered' for l in loan.line_ids):
                loan.state = 'closed'
            elif loan.state == 'closed':
                loan.state = 'active'


class KredilyLoanLine(models.Model):
    _name = 'kredily.loan.line'
    _description = 'Kredily Loan Schedule Line'
    _order = 'period, id'

    loan_id = fields.Many2one('kredily.loan', required=True, ondelete='cascade', index=True)
    period = fields.Date(string='Month', required=True)
    emi = fields.Float(string='EMI')
    interest_part = fields.Float(string='Interest')
    principal_part = fields.Float(string='Principal')
    state = fields.Selection([('scheduled', 'Scheduled'), ('recovered', 'Recovered')], default='scheduled')
