from odoo import models, fields


class KredilyCompanyPolicy(models.Model):
    _name = 'kredily.company.policy'
    _description = 'Kredily Company Policy'
    _order = 'id desc'

    name = fields.Char(string='Title', required=True)
    description = fields.Text(string='Description')
    attachment = fields.Binary(string='File')
    attachment_filename = fields.Char(string='File Name')


class KredilyPolicyAcceptance(models.Model):
    _name = 'kredily.policy.acceptance'
    _description = 'Kredily Policy Acceptance'
    _order = 'id desc'
    _sql_constraints = [
        ('policy_employee_uniq', 'unique(policy_id, employee_id)',
         'This policy has already been accepted by the employee.'),
    ]

    policy_id = fields.Many2one('kredily.company.policy', required=True, ondelete='cascade')
    employee_id = fields.Many2one('hr.employee', required=True, ondelete='cascade')
    accepted_on = fields.Datetime(default=fields.Datetime.now)
