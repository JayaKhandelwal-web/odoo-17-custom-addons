from odoo import models, fields


class KredilyEmployeeFamily(models.Model):
    _name = 'kredily.employee.family'
    _description = 'Kredily Employee Family Member / Emergency Contact'
    _order = 'id desc'

    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    kind = fields.Selection([
        ('member', 'Family Member'),
        ('emergency', 'Emergency Contact'),
    ], string='Kind', required=True, default='member')

    name = fields.Char(string='Name')
    relationship = fields.Selection([
        ('spouse', 'Spouse'),
        ('father', 'Father'),
        ('mother', 'Mother'),
        ('son', 'Son'),
        ('daughter', 'Daughter'),
        ('brother', 'Brother'),
        ('sister', 'Sister'),
        ('friend', 'Friend'),
        ('other', 'Other'),
    ], string='Relationship')

    # Family Member fields
    date_of_birth = fields.Date(string='Date of Birth')
    dependant = fields.Boolean(string='Dependant', default=False)

    # Emergency Contact fields
    phone_number = fields.Char(string='Phone Number')
