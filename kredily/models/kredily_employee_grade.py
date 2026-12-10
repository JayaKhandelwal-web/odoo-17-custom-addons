from odoo import models, fields


class KredilyEmployeeGrade(models.Model):
    _name = 'kredily.employee.grade'
    _description = 'Kredily Employee Grade'
    _order = 'name asc'

    name = fields.Char(string='Name', required=True)
