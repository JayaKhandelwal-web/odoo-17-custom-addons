from odoo import models, fields


class FleetServiceType(models.Model):
    _name = 'simply.fleet.service.type'
    _description = 'Fleet Service Type'
    _order = 'name'

    name = fields.Char(string='Service Type', required=True)
    description = fields.Text(string='Description')
    active = fields.Boolean(default=True)
