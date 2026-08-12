from odoo import models, fields


class SimplyFleetTechnician(models.Model):
    _name = 'simply.fleet.technician'
    _description = 'Fleet Technician'
    _rec_name = 'name'

    name = fields.Char(string='Name', required=True)
    rate_per_hour = fields.Float(string='Rate/Hour')
    working_days = fields.Char(string='Working Days')
    working_hours = fields.Char(string='Working Hours')
    active = fields.Boolean(default=True)
