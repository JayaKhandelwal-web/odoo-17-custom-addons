from datetime import timedelta, datetime
from odoo import models
from odoo.addons.resource.models.utils import float_to_time


class ResourceCalendar(models.Model):
    _inherit = 'resource.calendar'

    def _attendance_intervals_batch(self, start_dt, end_dt, resources=None, domain=None, tz=None, lunch=False):
        """Extend to support overnight shifts where hour_to >= 24 (next day)."""
        overnight = self.env['resource.calendar.attendance'].search([
            ('calendar_id', 'in', self.ids),
            ('hour_to', '>=', 24),
        ])

        if not overnight:
            return super()._attendance_intervals_batch(
                start_dt, end_dt, resources=resources, domain=domain, tz=tz, lunch=lunch
            )

        # Temporarily set hour_to to a valid value so super() doesn't crash
        saved = {att.id: att.hour_to for att in overnight}
        for att in overnight:
            att.with_context(no_recompute=True).sudo().write({'hour_to': saved[att.id] - 24})

        result = super()._attendance_intervals_batch(
            start_dt, end_dt, resources=resources, domain=domain, tz=tz, lunch=lunch
        )

        # Restore original hour_to values
        for att in overnight:
            att.with_context(no_recompute=True).sudo().write({'hour_to': saved[att.id]})

        # Shift the day_to by +1 day for overnight attendance intervals
        overnight_ids = set(overnight.ids)
        new_result = {}
        for resource, intervals in result.items():
            new_intervals = []
            for (start, stop, att) in intervals:
                if att.id in overnight_ids:
                    stop = stop + timedelta(days=1)
                new_intervals.append((start, stop, att))
            new_result[resource] = new_intervals

        return new_result
