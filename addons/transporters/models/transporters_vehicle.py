from odoo import models, fields


class TransportersVehicle(models.Model):
    _name = 'transporters.vehicle'
    _description = 'Transport Vehicle'
    _order = 'name'

    name = fields.Char(string='Registration No.', required=True)
    vehicle_type = fields.Char(string='Vehicle Type')
    capacity = fields.Float(string='Capacity')
    active = fields.Boolean(default=True)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
