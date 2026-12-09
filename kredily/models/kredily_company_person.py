from odoo import models, fields


class KredilyCompanyPerson(models.Model):
    _name = 'kredily.company.person'
    _description = 'Kredily Company Statutory Person'
    _order = 'id desc'

    company_id = fields.Many2one('res.company', required=True, ondelete='cascade')
    role = fields.Selection([
        ('director', 'Director'),
        ('auditor', 'Auditor'),
        ('company_secretary', 'Company Secretary'),
    ], string='Role', required=True)
    name = fields.Char(string='Name', required=True)
    email = fields.Char(string='Email ID')
    id_number = fields.Char(string='ID Number')
    phone = fields.Char(string='Phone Number')
