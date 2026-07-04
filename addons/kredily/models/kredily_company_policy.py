from odoo import models, fields


class KredilyCompanyPolicy(models.Model):
    _name = 'kredily.company.policy'
    _description = 'Kredily Company Policy'
    _order = 'id desc'

    name = fields.Char(string='Title', required=True)
    description = fields.Text(string='Description')
    attachment = fields.Binary(string='File')
    attachment_filename = fields.Char(string='File Name')
