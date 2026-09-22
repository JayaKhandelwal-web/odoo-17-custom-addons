from odoo import fields, models


class KredilyEmployeeCustomFieldValue(models.Model):
    _name = 'kredily.employee.custom.field.value'
    _description = 'Kredily Employee Custom Field Value'

    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, ondelete='cascade')
    field_id = fields.Many2one('kredily.employee.custom.field', string='Custom Field', required=True, ondelete='cascade')
    value = fields.Char(string='Value')

    _sql_constraints = [
        ('employee_field_uniq', 'unique(employee_id, field_id)', 'A value already exists for this employee and field.'),
    ]
