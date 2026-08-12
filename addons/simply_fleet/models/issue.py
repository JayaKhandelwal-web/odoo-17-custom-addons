from odoo import models, fields


class SimplyFleetIssue(models.Model):
    _name = 'simply.fleet.issue'
    _description = 'Vehicle Issue'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'reported_date desc'
    _rec_name = 'name'

    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Asset',
        required=True,
        ondelete='cascade',
        tracking=True
    )
    name = fields.Char(string='Issue', required=True, tracking=True)
    description = fields.Text(string='Description')
    status = fields.Selection([
        ('open', 'Open'),
        ('in_progress', 'In Progress'),
        ('closed', 'Closed'),
    ], string='Status', default='open', required=True, tracking=True)
    priority = fields.Selection([
        ('not_set', 'Not Set'),
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
    ], string='Priority', default='not_set', tracking=True)
    reported_date = fields.Date(
        string='Reported Date',
        required=True,
        default=fields.Date.context_today,
        tracking=True
    )
    reported_by_id = fields.Many2one(
        'res.users',
        string='Reported By',
        default=lambda self: self.env.user,
        tracking=True
    )
    odometer = fields.Float(string='Odometer')
    close_date = fields.Date(string='Close Date', tracking=True)
    reported_time = fields.Char(string='Reported Time')
    out_of_service = fields.Boolean(string='Asset Out of Service')
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')
    comments = fields.Text(string='Comments')
