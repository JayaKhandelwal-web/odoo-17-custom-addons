from odoo import models, fields


class KredilySubDepartment(models.Model):
    _name = 'kredily.sub.department'
    _description = 'Kredily Sub Department'
    _order = 'sequence asc, id asc'

    department_id = fields.Many2one('hr.department', required=True, ondelete='cascade')
    name = fields.Char(string='Name', required=True)
    sequence = fields.Integer(string='Sequence', default=10)
