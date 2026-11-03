from odoo import fields, models


class KredilyExportFile(models.Model):
    _name = 'kredily.export.file'
    _description = 'Kredily Generated Export File'
    _order = 'scheduled_on desc, id desc'

    request_type = fields.Char(string='Request Type', required=True)
    format = fields.Char(string='Format', default='XLSX')
    scheduled_on = fields.Datetime(string='Scheduled On', default=fields.Datetime.now)
    size_kb = fields.Float(string='Size (KB)')
    status = fields.Selection([
        ('success', 'Success'),
        ('processing', 'Processing'),
        ('failed', 'Failed'),
    ], string='Status', default='success', required=True)
    file = fields.Binary(string='File', attachment=True)
    file_filename = fields.Char(string='File Filename')
    requested_by = fields.Many2one('res.users', string='Requested By')

    def _to_dict(self):
        return {
            'id': self.id,
            'request_type': self.request_type,
            'format': self.format or '',
            'scheduled_on': self.scheduled_on.strftime('%d %b %Y, %I:%M %p') if self.scheduled_on else '',
            'size_kb': max(1, round(self.size_kb)) if self.size_kb else 0,
            'status': self.status,
            'status_label': dict(self._fields['status'].selection).get(self.status, self.status),
            'has_file': bool(self.file),
        }
