# -*- coding: utf-8 -*-
from odoo import models, fields, api
import calendar


class DieselPriceRegister(models.Model):
    _name = 'diesel.price.register'
    _description = 'Monthly Diesel Price Register'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'id desc'

    # ── Reference ──────────────────────────────────────────────
    name = fields.Char(
        string='Reference', required=True, copy=False,
        readonly=True, default='New', tracking=True)

    # ── Month / Year ───────────────────────────────────────────
    month = fields.Selection([
        ('1', 'January'), ('2', 'February'), ('3', 'March'),
        ('4', 'April'), ('5', 'May'), ('6', 'June'),
        ('7', 'July'), ('8', 'August'), ('9', 'September'),
        ('10', 'October'), ('11', 'November'), ('12', 'December'),
    ], string='Month', required=True, tracking=True)
    year = fields.Integer(
        string='Year', required=True,
        default=lambda self: fields.Date.today().year, tracking=True)

    title = fields.Char(
        string='Title', compute='_compute_title', store=True)

    # ── Daily Price Lines ──────────────────────────────────────
    line_ids = fields.One2many(
        'diesel.price.line', 'register_id', string='Daily Prices')

    # ── Computed ───────────────────────────────────────────────
    total_price = fields.Float(
        string='Total', compute='_compute_stats', store=True, digits=(10, 2))
    average_price = fields.Float(
        string='Average', compute='_compute_stats', store=True, digits=(10, 2))
    day_count = fields.Integer(
        string='Days', compute='_compute_stats', store=True)

    # ── Status ─────────────────────────────────────────────────
    state = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
        ('cancelled', 'Cancelled'),
    ], default='draft', string='Status', tracking=True)

    # ── Sequence ───────────────────────────────────────────────
    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = (
                    self.env['ir.sequence'].next_by_code(
                        'diesel.price.register') or 'New')
        return super().create(vals_list)

    # ── Computed Title ─────────────────────────────────────────
    @api.depends('month', 'year')
    def _compute_title(self):
        month_names = {
            '1': 'January', '2': 'February', '3': 'March',
            '4': 'April', '5': 'May', '6': 'June',
            '7': 'July', '8': 'August', '9': 'September',
            '10': 'October', '11': 'November', '12': 'December',
        }
        for rec in self:
            if rec.month and rec.year:
                rec.title = f"{month_names.get(rec.month, '')} {rec.year} Diesel Average"
            else:
                rec.title = 'Diesel Price Register'

    # ── Compute Stats ──────────────────────────────────────────
    @api.depends('line_ids.diesel_price')
    def _compute_stats(self):
        for rec in self:
            prices = rec.line_ids.mapped('diesel_price')
            count = len(prices)
            total = sum(prices)
            rec.day_count = count
            rec.total_price = round(total, 2)
            rec.average_price = round(total / count, 2) if count else 0.0

    # ── Auto-generate lines for the month ─────────────────────
    def action_generate_lines(self):
        """Auto-generate one line per day of the selected month."""
        self.ensure_one()
        if not self.month or not self.year:
            return
        self.line_ids.unlink()
        month_int = int(self.month)
        days_in_month = calendar.monthrange(self.year, month_int)[1]
        lines = []
        for day in range(1, days_in_month + 1):
            date = fields.Date.from_string(
                f'{self.year}-{month_int:02d}-{day:02d}')
            lines.append({
                'register_id': self.id,
                'date': date,
                'diesel_price': 0.0,
            })
        self.env['diesel.price.line'].create(lines)

    def action_confirm(self):
        self.state = 'confirmed'

    def action_cancel(self):
        self.state = 'cancelled'

    def action_reset_draft(self):
        self.state = 'draft'

    def action_print(self):
        return self.env.ref(
            'diesel_price_register.action_report_diesel_price').report_action(self)


class DieselPriceLine(models.Model):
    _name = 'diesel.price.line'
    _description = 'Daily Diesel Price'
    _order = 'date asc'

    register_id = fields.Many2one(
        'diesel.price.register', string='Register', ondelete='cascade')
    sno = fields.Integer(
        string='S.No', compute='_compute_sno', store=False)
    date = fields.Date(string='Date', required=True)
    diesel_price = fields.Float(
        string='Diesel Price INR', digits=(10, 2), required=True)

    @api.depends('register_id.line_ids')
    def _compute_sno(self):
        for rec in self:
            lines = rec.register_id.line_ids.sorted('date')
            ids = lines.ids
            rec.sno = ids.index(rec.id) + 1 if rec.id in ids else 0
