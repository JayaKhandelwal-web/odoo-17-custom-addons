from odoo import fields, models


class KredilyRegularisationRequest(models.Model):
    _name = 'kredily.regularisation.request'
    _description = 'Kredily Attendance Regularisation Request'
    _order = 'request_date desc, id desc'

    employee_id = fields.Many2one('hr.employee', string='Employee', required=True, ondelete='cascade')
    attendance_date = fields.Date(string='Attendance Date', required=True)
    requested_in_time = fields.Char(string='Requested In Time')
    requested_out_time = fields.Char(string='Requested Out Time')
    reason = fields.Char(string='Reason')
    status = fields.Selection([
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ], string='Status', default='pending', required=True)
    request_date = fields.Datetime(string='Requested On', default=fields.Datetime.now)

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        return {
            'id': self.id,
            'attendance_date': self.attendance_date.strftime('%d %b %Y') if self.attendance_date else '',
            'requested_in_time': self.requested_in_time or '',
            'requested_out_time': self.requested_out_time or '',
            'reason': self.reason or '',
            'status': status_label,
            'raw_status': self.status,
            'request_date': self.request_date.strftime('%d %b %Y') if self.request_date else '',
        }
