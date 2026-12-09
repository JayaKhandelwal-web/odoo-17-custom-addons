from odoo import models, fields


class KredilyEmployeeCustomField(models.Model):
    _name = 'kredily.employee.custom.field'
    _description = 'Kredily Employee Custom Field'
    _order = 'sequence asc, id asc'

    name = fields.Char(string='Name', required=True)
    field_type = fields.Selection([
        ('number', 'Number'),
        ('text', 'Text'),
        ('date', 'Date'),
        ('dropdown', 'Dropdown'),
        ('checkbox', 'Checkbox'),
    ], string='Type', required=True, default='text')
    is_required = fields.Boolean(string='Is Required', default=False)
    sequence = fields.Integer(string='Sequence', default=10)
