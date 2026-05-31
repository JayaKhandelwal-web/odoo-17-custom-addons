from odoo import models, fields, api
from dateutil.relativedelta import relativedelta


class LogbookSheetWizard(models.TransientModel):
    _name = 'transport.logbook.sheet.wizard'
    _description = 'Open Monthly Logbook Sheet'

    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Vehicle', required=True)
    month = fields.Date(
        string='Month',
        required=True,
        default=lambda self: fields.Date.today().replace(day=1),
    )
    company_id = fields.Many2one('transport.company', string='Company', required=True)

    @api.onchange('vehicle_id')
    def _onchange_vehicle_id(self):
        if not self.vehicle_id:
            return
        last = self.env['transport.logbook.entry'].search(
            [('vehicle_id', '=', self.vehicle_id.id)],
            limit=1, order='date desc',
        )
        if last and last.company_id:
            self.company_id = last.company_id

    def _get_vehicle_type(self):
        last = self.env['transport.logbook.entry'].search(
            [('vehicle_id', '=', self.vehicle_id.id)],
            limit=1, order='date desc',
        )
        if last:
            return last.vehicle_type
        try:
            if self.vehicle_id.vehicle_type_id:
                name = (self.vehicle_id.vehicle_type_id.name or '').lower()
                code = (self.vehicle_id.vehicle_type_id.code or '').lower()
                if 'bus' in name or 'bus' in code:
                    return 'bus'
        except Exception:
            pass
        return 'cab'

    def action_open_sheet(self):
        self.ensure_one()

        month_start = self.month.replace(day=1)
        month_end = month_start + relativedelta(months=1, days=-1)
        vehicle_type = self._get_vehicle_type()

        # Find already existing entries for this vehicle+month
        existing = self.env['transport.logbook.entry'].search([
            ('vehicle_id', '=', self.vehicle_id.id),
            ('date', '>=', month_start),
            ('date', '<=', month_end),
        ])
        existing_dates = {e.date for e in existing}

        # Create entries for every missing day of the month
        current = month_start
        to_create = []
        while current <= month_end:
            if current not in existing_dates:
                is_sunday = current.weekday() == 6
                to_create.append({
                    'vehicle_id': self.vehicle_id.id,
                    'vehicle_type': vehicle_type,
                    'company_id': self.company_id.id,
                    'date': current,
                    'trip_number': 0 if is_sunday else 1,
                    'running_km': 0.0,
                    'extra_distance': 0.0,
                    'start_odometer': 0.0,
                    'end_odometer': 0.0,
                })
            current += relativedelta(days=1)

        if to_create:
            self.env['transport.logbook.entry'].create(to_create)

        return {
            'name': '%s — %s' % (self.vehicle_id.name, month_start.strftime('%B %Y')),
            'type': 'ir.actions.act_window',
            'res_model': 'transport.logbook.entry',
            'view_mode': 'list,form',
            'views': [
                (self.env.ref(
                    'transport_logbook.view_transport_logbook_entry_sheet_tree'
                ).id, 'list'),
                (False, 'form'),
            ],
            'domain': [
                ('vehicle_id', '=', self.vehicle_id.id),
                ('date', '>=', month_start),
                ('date', '<=', month_end),
            ],
            'context': {
                'default_vehicle_id': self.vehicle_id.id,
                'default_vehicle_type': vehicle_type,
                'default_company_id': self.company_id.id,
            },
            'target': 'current',
        }
