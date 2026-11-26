from odoo import api, fields, models


class ResPartnerTransporters(models.Model):
    """Extends the standard Contacts model with the fields the reference
    transporters.io 'View Customers' grid shows that have no Odoo-core
    equivalent (Staff, Credit Limit, Last Order, Orders/Confirmed).
    Category reuses the existing core `category_id` tags field."""
    _inherit = 'res.partner'

    transporters_staff_id = fields.Many2one('res.users', string='Staff')
    transporters_contact_name = fields.Char(string='Contact Name')
    transporters_registered_name = fields.Char(string='Registered Company Name')
    transporters_facebook = fields.Char(string='Facebook')
    transporters_skype = fields.Char(string='Skype')
    transporters_credit_limit = fields.Float(string='Credit Limit')
    transporters_order_ids = fields.One2many('transporters.order', 'customer_id', string='Transport Orders')
    transporters_orders_count = fields.Integer(string='Orders Count', compute='_compute_transporters_order_stats')
    transporters_confirmed_orders_count = fields.Integer(
        string='Confirmed Orders Count', compute='_compute_transporters_order_stats')
    transporters_last_order_date = fields.Date(
        string='Last Order Date', compute='_compute_transporters_order_stats')

    @api.depends('transporters_order_ids.state', 'transporters_order_ids.order_date')
    def _compute_transporters_order_stats(self):
        for partner in self:
            orders = partner.transporters_order_ids
            partner.transporters_orders_count = len(orders)
            partner.transporters_confirmed_orders_count = len(orders.filtered(lambda o: o.state == 'confirmed'))
            dates = orders.mapped('order_date')
            partner.transporters_last_order_date = max(dates) if dates else False
