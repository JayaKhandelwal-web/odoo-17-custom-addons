from odoo import models, fields, api


class TransportersOrder(models.Model):
    _name = 'transporters.order'
    _description = 'Transport Order'
    _order = 'id desc'
    _inherit = ['mail.thread', 'mail.activity.mixin']

    name = fields.Char(string='Order', required=True, copy=False, readonly=True, default='New')

    customer_id = fields.Many2one('res.partner', string='Customer', required=True)
    driver_id = fields.Many2one('transporters.driver', string='Driver')
    vehicle_id = fields.Many2one('transporters.vehicle', string='Vehicle')

    order_date = fields.Date(string='Order Date', default=fields.Date.context_today, required=True)
    travel_date = fields.Date(string='Travel Date')

    user_id = fields.Many2one('res.users', string='Salesperson', default=lambda self: self.env.user)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
    currency_id = fields.Many2one(related='company_id.currency_id', string='Currency')

    amount_total = fields.Monetary(string='Order Amount', currency_field='currency_id')
    amount_paid = fields.Monetary(string='Amount Paid', currency_field='currency_id')
    amount_due = fields.Monetary(string='Amount Due', currency_field='currency_id', compute='_compute_amount_due', store=True)

    state = fields.Selection([
        ('quote', 'Quote'),
        ('unconfirmed', 'Unconfirmed'),
        ('confirmed', 'Confirmed'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='quote', tracking=True)

    payment_state = fields.Selection([
        ('not_paid', 'Unpaid'),
        ('partial', 'Partially Paid'),
        ('paid', 'Paid'),
    ], string='Payment Status', compute='_compute_payment_state', store=True)

    @api.depends('amount_total', 'amount_paid')
    def _compute_amount_due(self):
        for order in self:
            order.amount_due = order.amount_total - order.amount_paid

    @api.depends('amount_total', 'amount_paid')
    def _compute_payment_state(self):
        for order in self:
            if order.amount_total <= 0 or order.amount_paid <= 0:
                order.payment_state = 'not_paid'
            elif order.amount_paid < order.amount_total:
                order.payment_state = 'partial'
            else:
                order.payment_state = 'paid'

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('transporters.order') or 'New'
        return super().create(vals_list)

    def action_confirm(self):
        self.write({'state': 'confirmed'})

    def action_unconfirm(self):
        self.write({'state': 'unconfirmed'})

    def action_complete(self):
        self.write({'state': 'completed'})

    def action_cancel(self):
        self.write({'state': 'cancelled'})

    def action_reset_to_quote(self):
        self.write({'state': 'quote'})
