from odoo import models, fields


class FleetServiceStation(models.Model):
    _name = 'simply.fleet.service.station'
    _description = 'Service Station'
    _order = 'name'

    name = fields.Char(string='Service Station', required=True)
    address = fields.Char(string='Address', required=True)
    phone = fields.Char(string='Phone', required=True)
    active = fields.Boolean(default=True)
