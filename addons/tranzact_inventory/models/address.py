from odoo import models, fields


class TranzactAddress(models.Model):
    _name = 'tranzact.address'
    _description = 'TranZact Address'
    _order = 'name'

    name = fields.Char(string='Location Name', required=True)
    address_line_1 = fields.Char(string='Address Line 1')
    address_line_2 = fields.Char(string='Address Line 2')
    pincode = fields.Char(string='Pincode')
    city = fields.Char(string='City')
    state_name = fields.Char(string='State')
    country_name = fields.Char(string='Country', default='India')
    gst_number = fields.Char(string='GSTIN')
    gst_type = fields.Selection([
        ('Regular', 'Regular'),
        ('Composition', 'Composition'),
        ('Unregistered', 'Unregistered'),
        ('Consumer', 'Consumer'),
        ('Overseas', 'Overseas'),
        ('SEZ', 'SEZ'),
        ('Deemed Export', 'Deemed Export'),
    ], string='GSTIN Type', default='Regular')
    address_type = fields.Selection([
        ('billing', 'Billing Address'),
        ('delivery', 'Delivery Location'),
    ], string='Address Type', required=True, default='billing')
    # kept for backward compat
    address_line = fields.Text(string='Address (legacy)')
    state_id = fields.Many2one('res.country.state', string='State (legacy)')
    country_id = fields.Many2one('res.country', string='Country (legacy)')
    type = fields.Selection([
        ('regular', 'Regular'),
        ('other', 'Other'),
    ], string='Type', default='regular')
