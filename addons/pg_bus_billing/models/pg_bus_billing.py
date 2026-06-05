# -*- coding: utf-8 -*-
from odoo import models, fields, api


class PgBusBilling(models.Model):
    _name = 'pg.bus.billing'
    _description = 'P&G Bus Monthly Billing Statement'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'date desc, id desc'

    # ── Reference ──────────────────────────────────────────────
    name = fields.Char(
        string='Reference', required=True, copy=False,
        readonly=True, default='New', tracking=True)

    # ── Header Info ────────────────────────────────────────────
    company_name = fields.Char(
        string='Company Name',
        default='PROCTOR & GAMBLE HOME PRODUCT LIMITED')
    company_location = fields.Char(
        string='Location',
        default='IND AREA MANDIDEEP M.P.')
    date = fields.Date(
        string='Date', required=True,
        default=fields.Date.context_today, tracking=True)
    month_year = fields.Char(
        string='Month / Year',
        help='e.g. MAY, 2026')
    period_from = fields.Date(string='Period From')
    period_to = fields.Date(string='Period To')

    # ── Lines ──────────────────────────────────────────────────
    line_ids = fields.One2many(
        'pg.bus.billing.line', 'billing_id', string='Bus Lines')

    # ── Totals ─────────────────────────────────────────────────
    total_run_km = fields.Float(
        string='Total Run KM', compute='_compute_totals', store=True)
    total_diesel_litres = fields.Float(
        string='Total Diesel (Ltr)', compute='_compute_totals', store=True)
    total_diesel_cost = fields.Float(
        string='Total Diesel Cost', compute='_compute_totals', store=True)
    total_monthly_amount = fields.Float(
        string='Total Monthly Amount', compute='_compute_totals', store=True)
    grand_total = fields.Float(
        string='Grand Total (₹)', compute='_compute_totals', store=True)

    # ── Notes ──────────────────────────────────────────────────
    notes = fields.Text(string='Remarks / Notes')

    # ── Status ─────────────────────────────────────────────────
    state = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
        ('approved', 'Approved'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='draft', tracking=True)

    # ── Sequence ───────────────────────────────────────────────
    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = (
                    self.env['ir.sequence'].next_by_code('pg.bus.billing') or 'New')
        return super().create(vals_list)

    # ── Compute Totals ─────────────────────────────────────────
    @api.depends('line_ids.run_km', 'line_ids.diesel_litres',
                 'line_ids.diesel_cost', 'line_ids.monthly_amount',
                 'line_ids.total')
    def _compute_totals(self):
        for rec in self:
            rec.total_run_km = sum(rec.line_ids.mapped('run_km'))
            rec.total_diesel_litres = sum(rec.line_ids.mapped('diesel_litres'))
            rec.total_diesel_cost = sum(rec.line_ids.mapped('diesel_cost'))
            rec.total_monthly_amount = sum(rec.line_ids.mapped('monthly_amount'))
            rec.grand_total = sum(rec.line_ids.mapped('total'))

    # ── Actions ────────────────────────────────────────────────
    def action_confirm(self):
        self.state = 'confirmed'

    def action_approve(self):
        self.state = 'approved'

    def action_cancel(self):
        self.state = 'cancelled'

    def action_reset_draft(self):
        self.state = 'draft'

    def action_print(self):
        return self.env.ref(
            'pg_bus_billing.action_report_pg_bus_billing').report_action(self)


class PgBusBillingLine(models.Model):
    _name = 'pg.bus.billing.line'
    _description = 'P&G Bus Billing Line'
    _order = 'sequence, id'

    billing_id = fields.Many2one(
        'pg.bus.billing', string='Billing', ondelete='cascade')
    sequence = fields.Integer(string='SL No.', default=10)

    bus_no = fields.Char(string='Bus No.', required=True,
                         help='Vehicle Registration Number e.g. MP04YR3177')
    bus_name = fields.Char(string='Route / Area',
                           help='Bus route name e.g. LAMBAKHERA')

    run_km = fields.Float(string='Run K.M.', digits=(10, 0))
    d_average = fields.Float(
        string='D. Average (KM/Ltr)', digits=(10, 2), default=3.6,
        help='Diesel average in KM per litre')
    diesel_litres = fields.Float(
        string='Diesel (Ltr)', digits=(10, 2),
        compute='_compute_diesel', store=True, readonly=False,
        help='Auto-computed: Run KM / D.Average. Can be overridden.')
    d_rate = fields.Float(
        string='D. Rate (₹/Ltr)', digits=(10, 2), default=94.86,
        help='Diesel price per litre')
    diesel_cost = fields.Float(
        string='Diesel Cost (₹)', digits=(10, 2),
        compute='_compute_diesel', store=True, readonly=False)
    monthly_amount = fields.Float(
        string='Mon. Amount (₹)', digits=(10, 2))
    total = fields.Float(
        string='Total (₹)', digits=(10, 2),
        compute='_compute_total', store=True)

    # ── Compute diesel litres & cost ───────────────────────────
    @api.depends('run_km', 'd_average', 'd_rate')
    def _compute_diesel(self):
        for line in self:
            if line.d_average and line.d_average != 0:
                line.diesel_litres = round(line.run_km / line.d_average, 2)
            else:
                line.diesel_litres = 0.0
            line.diesel_cost = round(line.diesel_litres * line.d_rate, 2)

    # ── Compute total ──────────────────────────────────────────
    @api.depends('diesel_cost', 'monthly_amount')
    def _compute_total(self):
        for line in self:
            line.total = line.diesel_cost + line.monthly_amount
