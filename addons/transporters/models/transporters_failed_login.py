from odoo import fields, models


class TransportersFailedLogin(models.Model):
    _name = 'transporters.failed.login'
    _description = 'Failed Login Attempt'
    _order = 'create_date desc, id desc'

    login = fields.Char(readonly=True)
    reason = fields.Selection(
        [
            ('bad_password', 'Bad password'),
            ('unknown_user', 'Unknown login'),
            ('empty_password', 'No password entered'),
        ],
        readonly=True,
    )
    ip = fields.Char(readonly=True)
    user_id = fields.Many2one('res.users', readonly=True, ondelete='set null')
