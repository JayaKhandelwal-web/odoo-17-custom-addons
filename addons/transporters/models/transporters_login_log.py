from odoo import fields, models


class TransportersLoginLog(models.Model):
    """Successful sign-ins with the IP address and browser used, shown as Last IP / UA on the Security page."""
    _name = 'transporters.login.log'
    _description = 'Successful Login'
    _order = 'create_date desc, id desc'

    user_id = fields.Many2one('res.users', required=True, readonly=True, ondelete='cascade')
    ip = fields.Char(readonly=True)
    user_agent = fields.Char(readonly=True)
