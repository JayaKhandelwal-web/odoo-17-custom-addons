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
    pickup_location = fields.Char(string='Pickup Location')
    drop_location = fields.Char(string='Drop Location')
    cargo = fields.Char(string='Cargo')

    # Tracks whether anyone has opened this order yet — drives the
    # "Unopened"/"Opened" chip on the Orders list, matching the reference
    # app's lead-freshness indicator. Flipped on first dialog open.
    is_opened = fields.Boolean(string='Opened', default=False, copy=False)

    company_name = fields.Char(string='Company Name')
    enquiry_source = fields.Selection([
        ('website', 'Website'),
        ('email', 'Email'),
        ('phone', 'Phone'),
        ('walk_in', 'Walk-in'),
        ('live_chat', 'Live chat'),
        ('ai_chatbot', 'AI chatbot'),
        ('hire_a_bus', 'Hire A Bus'),
        ('other', 'Other'),
        # Legacy values kept so existing orders still display; no longer offered in New Order.
        ('referral', 'Referral'),
        ('repeat_customer', 'Repeat Customer'),
    ], string='Enquiry Source')

    passenger_name = fields.Char(string='Lead Passenger Name')
    passenger_position = fields.Char(string='Lead Passenger Position')
    passenger_email = fields.Char(string='Lead Passenger Email')
    passenger_phone = fields.Char(string='Lead Passenger Phone')

    leg_ids = fields.One2many('transporters.order.leg', 'order_id', string='Transport Legs', copy=True)
    line_ids = fields.One2many('transporters.order.line', 'order_id', string='Order Lines', copy=True)

    order_date = fields.Date(string='Order Date', default=fields.Date.context_today, required=True)
    travel_date = fields.Date(string='Travel Date')
    travel_time = fields.Char(string='Travel Time')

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
        ('template', 'Template'),
    ], string='Status', default='quote', tracking=True)

    # Sales-pipeline stage for the Orders Kanban board — deliberately separate
    # from `state` above: `state` drives the dashboard's operational tiles
    # (jobs today/unallocated/etc.), while `stage` tracks where a deal sits
    # in the enquiry-to-won funnel shown on the Orders page.
    stage = fields.Selection([
        ('enquiry', 'Enquiry'),
        ('quoted', 'Quoted'),
        ('negotiating', 'Negotiating'),
        ('won', 'Won'),
        ('lost', 'Lost'),
    ], string='Pipeline Stage', default='enquiry', tracking=True)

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
        orders = super().create(vals_list)
        orders._sync_first_leg_fields()
        return orders

    def write(self, vals):
        res = super().write(vals)
        if 'leg_ids' in vals:
            self._sync_first_leg_fields()
        return res

    def _sync_first_leg_fields(self):
        # Keeps the order's own pickup/drop/travel/vehicle/driver fields
        # mirroring its first transport leg, so the Orders list and the
        # native form keep showing a single "journey" per order without
        # needing to know about `leg_ids` at all.
        for order in self:
            legs = order.leg_ids.sorted(lambda l: (l.sequence, l.id))
            if not legs:
                continue
            first = legs[0]
            super(TransportersOrder, order).write({
                'pickup_location': first.pickup_location,
                'drop_location': first.drop_location,
                'travel_date': first.travel_date,
                'travel_time': first.travel_time,
                'vehicle_id': first.vehicle_id.id,
                'driver_id': first.driver_id.id,
            })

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
