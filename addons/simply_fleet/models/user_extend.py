from odoo import models, fields


class ResUsersInherit(models.Model):
    _inherit = 'res.users'

    joining_date = fields.Date(string='Joining Date')
    address = fields.Char(string='Address')
    comments = fields.Text(string='Comments')


class UserDocument(models.Model):
    _name = 'simply.fleet.user.document'
    _description = 'User Document'
    _order = 'id desc'

    user_id = fields.Many2one('res.users', string='User', required=True, ondelete='cascade')
    document_name = fields.Char(string='Document Name', required=True)
    document_file = fields.Binary(string='File')
    file_name = fields.Char(string='File Name')
    license_number = fields.Char(string='License #')
    expiry = fields.Date(string='Expiry')
    address = fields.Char(string='Address')
