from odoo import fields, models


class ResourceCalendarAttendance(models.Model):
    _inherit = 'resource.calendar.attendance'

    day_period = fields.Selection(
        selection_add=[('night', 'Night')],
        ondelete={'night': 'set default'},
    )
