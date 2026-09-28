from odoo import api, fields, models


class KredilyBiometricDevice(models.Model):
    _name = 'kredily.biometric.device'
    _description = 'Kredily Biometric Attendance Device'
    _order = 'name'

    name = fields.Char(string='Device Name', required=True)
    serial_number = fields.Char(string='Serial Number', required=True)
    location = fields.Char(string='Location')
    status = fields.Selection([
        ('draft', 'Not Connected'),
        ('connected', 'Connected'),
        ('disconnected', 'Disconnected'),
    ], string='Status', default='draft', required=True)
    last_connection = fields.Datetime(string='Last Connection')

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        return {
            'id': self.id,
            'name': self.name,
            'serial_number': self.serial_number or '',
            'location': self.location or '',
            'status': status_label,
            'raw_status': self.status,
            'last_connection': self.last_connection.strftime('%d %b %Y, %I:%M %p') if self.last_connection else '',
        }


class KredilyBiometricAuditLog(models.Model):
    _name = 'kredily.biometric.audit.log'
    _description = 'Kredily Biometric Device Audit Log'
    _order = 'attempt_time desc'

    device_id = fields.Many2one('kredily.biometric.device', string='Device', ondelete='cascade')
    serial_number = fields.Char(string='Serial No.')
    log_date = fields.Date(string='Date', required=True)
    attempt_time = fields.Datetime(string='Attempt Time')
    fetch_time = fields.Datetime(string='Fetch Time')
    total_punches = fields.Integer(string='Total Punches', default=0)
    status = fields.Selection([
        ('success', 'Success'),
        ('partial', 'Partial'),
        ('failed', 'Failed'),
    ], string='Status', default='success')
    failure_reason = fields.Char(string='Failure Reason')

    @api.model
    def record_sync(self, serial_number, total_punches=0, status='success', failure_reason='', fetch_time=None):
        """Write one audit row for a device sync attempt and refresh the device's connection state.

        Meant to be called by whatever ingests punches from a device (e.g. an iClock push endpoint).
        """
        now = fields.Datetime.now()
        device = self.env['kredily.biometric.device'].sudo().search([('serial_number', '=', serial_number)], limit=1)
        if device:
            device.write({
                'status': 'disconnected' if status == 'failed' else 'connected',
                'last_connection': now,
            })
        return self.sudo().create({
            'device_id': device.id or False,
            'serial_number': serial_number,
            'log_date': fields.Date.context_today(self),
            'attempt_time': now,
            'fetch_time': fetch_time or (now if status != 'failed' else False),
            'total_punches': total_punches,
            'status': status,
            'failure_reason': failure_reason or False,
        })

    def _local_time(self, value):
        return fields.Datetime.context_timestamp(self, value) if value else False

    def _to_dict(self):
        status_label = dict(self._fields['status'].selection).get(self.status, self.status)
        attempt = self._local_time(self.attempt_time)
        fetch = self._local_time(self.fetch_time)
        return {
            'id': self.id,
            'serial_number': self.serial_number or (self.device_id.serial_number if self.device_id else ''),
            'log_date': self.log_date.strftime('%d-%b-%Y') if self.log_date else '',
            'log_date_iso': self.log_date.isoformat() if self.log_date else '',
            'attempt_time': attempt.strftime('%I:%M %p') if attempt else '',
            'attempt_iso': attempt.isoformat() if attempt else '',
            'fetch_time': fetch.strftime('%I:%M %p') if fetch else '',
            'total_punches': self.total_punches,
            'status': status_label,
            'raw_status': self.status,
            'failure_reason': self.failure_reason or '',
        }
