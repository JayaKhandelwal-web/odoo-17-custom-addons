from odoo import models, fields, api


class SimplyFleetUserRenewal(models.Model):
    _name = 'simply.fleet.user.renewal'
    _description = 'User Renewal'
    _order = 'due_date'

    employee_id = fields.Many2one('hr.employee', string='Name', required=True)
    user_document_id = fields.Many2one(
        'simply.fleet.user.document', string='User Document', copy=False, index=True, ondelete='cascade',
        help='Set when this renewal is the expiry reminder of a document on the user\'s profile.')
    document_name_id = fields.Many2one('simply.fleet.document.name', string='Document Name', required=True)
    is_recurring = fields.Boolean(string='Recurring', default=True)
    recurring_interval_days = fields.Integer(string='Recurring Interval (Days)')
    due_date = fields.Date(string='Expiry')
    last_renewed_date = fields.Date(string='Last Renewed')
    active = fields.Boolean(default=True)
    notify_before_days = fields.Integer(string='Notify Before (Days)')

    is_overdue = fields.Boolean(string='Overdue', compute='_compute_status', store=False)
    status_days = fields.Integer(string='Status Days', compute='_compute_status', store=False)

    @api.depends('due_date')
    def _compute_status(self):
        today = fields.Date.today()
        for rec in self:
            if rec.due_date:
                delta = (today - rec.due_date).days
                rec.is_overdue = delta > 0
                rec.status_days = abs(delta)
            else:
                rec.is_overdue = False
                rec.status_days = 0
