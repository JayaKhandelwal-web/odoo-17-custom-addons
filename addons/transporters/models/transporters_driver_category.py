from odoo import fields, models


class TransportersDriverCategory(models.Model):
    _name = 'transporters.driver.category'
    _description = 'Driver Category'
    _order = 'name'

    name = fields.Char(string='Category name', required=True)
    icon = fields.Binary(string='Category icon', attachment=True)
    active = fields.Boolean(default=True)
