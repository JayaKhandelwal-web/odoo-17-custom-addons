from odoo import models, fields, api

WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


class KredilyHoliday(models.Model):
    _name = 'kredily.holiday'
    _description = 'Kredily Holiday'
    _order = 'date asc'

    name = fields.Char(string='Name', required=True)
    date = fields.Date(string='Date', required=True)
    location = fields.Char(string='Location(s)')
    holiday_type = fields.Selection([
        ('optional', 'Optional Holiday'),
        ('mandatory', 'Mandatory Holiday'),
        ('event', 'Company Event'),
    ], string='Type', default='mandatory', required=True)

    def _to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'date': self.date.strftime('%d/%m/%Y') if self.date else '',
            'date_iso': self.date.isoformat() if self.date else '',
            'weekday': WEEKDAY_NAMES[self.date.weekday()] if self.date else '',
            'location': self.location or '',
            'holiday_type': self.holiday_type,
        }

    @api.model
    def get_holiday_list(self):
        records = self.search([])
        return [r._to_dict() for r in records]

    @staticmethod
    def _clean_vals(vals):
        return {
            'name': vals.get('name'),
            'date': vals.get('date') or False,
            'location': vals.get('location') or '',
            'holiday_type': vals.get('holiday_type') or 'mandatory',
        }

    @api.model
    def create_holiday(self, vals):
        record = self.create(self._clean_vals(vals))
        return record._to_dict()

    @api.model
    def update_holiday(self, record_id, vals):
        record = self.browse(record_id)
        if record.exists():
            rec_vals = {}
            if 'name' in vals:
                rec_vals['name'] = vals['name']
            if 'date' in vals:
                rec_vals['date'] = vals['date'] or False
            if 'location' in vals:
                rec_vals['location'] = vals['location'] or ''
            if 'holiday_type' in vals:
                rec_vals['holiday_type'] = vals['holiday_type'] or 'mandatory'
            record.write(rec_vals)
            return record._to_dict()
        return False

    @api.model
    def delete_holiday(self, record_id):
        record = self.browse(record_id)
        if record.exists():
            record.unlink()
            return True
        return False
