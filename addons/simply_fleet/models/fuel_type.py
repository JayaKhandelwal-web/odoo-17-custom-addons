from odoo import models, fields


class SimplyFleetFuelType(models.Model):
    _name = 'simply.fleet.fuel.type'
    _description = 'Fuel Type'
    _order = 'sequence, name'

    name = fields.Char(string='Fuel Type', required=True)
    key = fields.Char(string='Key', required=True, help='Maps to legacy selection key')
    sequence = fields.Integer(default=10)

    _sql_constraints = [
        ('key_uniq', 'unique(key)', 'Fuel type key must be unique!')
    ]
