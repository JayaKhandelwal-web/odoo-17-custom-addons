from odoo import models, fields


class TransportersDriver(models.Model):
    _name = 'transporters.driver'
    _description = 'Transport Driver'
    _order = 'name'

    name = fields.Char(string='Driver Name', required=True)
    phone = fields.Char(string='Phone')
    license_number = fields.Char(string='License No.')
    active = fields.Boolean(default=True)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
