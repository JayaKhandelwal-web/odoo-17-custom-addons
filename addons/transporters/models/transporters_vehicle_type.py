from odoo import models, fields


class TransportersVehicleType(models.Model):
    _name = 'transporters.vehicle.type'
    _description = 'Vehicle Type'
    _order = 'sequence, id'

    name = fields.Char(string='Vehicle Type', required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
