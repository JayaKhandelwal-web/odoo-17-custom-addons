from odoo import api, fields, models


class ResourceCalendarAttendance(models.Model):
    _inherit = 'resource.calendar.attendance'

    day_period = fields.Selection(
        selection_add=[('night', 'Night')],
        ondelete={'night': 'set default'},
    )

    # Auto-derive dayofweek from date_from whenever date_from is set.
    # store=True so it persists; readonly=False so it can still be set manually.
    dayofweek = fields.Selection(
        compute='_compute_dayofweek_from_date',
        store=True,
        readonly=False,
    )

    @api.depends('date_from')
    def _compute_dayofweek_from_date(self):
        for rec in self:
            if rec.date_from:
                rec.dayofweek = str(rec.date_from.weekday())

    @api.onchange('hour_from', 'hour_to')
    def _onchange_hours(self):
        self.hour_from = min(max(self.hour_from, 0.0), 23.99)
        self.hour_to = min(max(self.hour_to, 0.0), 24.0)

        # For night shifts crossing midnight, hour_to < hour_from is valid.
        # Only enforce order for non-night shifts.
        if self.day_period != 'night':
            self.hour_to = max(self.hour_to, self.hour_from)
