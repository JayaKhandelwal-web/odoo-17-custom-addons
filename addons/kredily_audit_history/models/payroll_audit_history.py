from odoo import fields, models


class PayrollAuditHistory(models.Model):
    _name = 'payroll.audit.history'
    _description = 'Payroll Audit History'
    _order = 'schedule_on desc'

    schedule_on = fields.Datetime(string='Schedule On', required=True)
    request_type = fields.Char(string='Request Type', required=True)
    status = fields.Selection([
        ('completed', 'Completed'),
        ('pending', 'Pending'),
        ('failed', 'Failed'),
    ], string='Status', default='completed')
    outcome_pass = fields.Integer(string='Pass', default=0)
    outcome_fail = fields.Integer(string='Fail', default=0)
    actioned_by = fields.Char(string='Actioned By')
