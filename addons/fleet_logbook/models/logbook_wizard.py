import calendar
from odoo import models, fields, api
from datetime import date


class FleetLogbookWizard(models.TransientModel):
    _name = 'fleet.logbook.wizard'
    _description = 'Fleet Logbook Selector'

    vehicle_type = fields.Selection([
        ('bus', 'Bus'),
        ('cab', 'Cab'),
    ], required=True, default='bus')

    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
    )

    month = fields.Selection([
        ('1', 'January'), ('2', 'February'), ('3', 'March'),
        ('4', 'April'), ('5', 'May'), ('6', 'June'),
        ('7', 'July'), ('8', 'August'), ('9', 'September'),
        ('10', 'October'), ('11', 'November'), ('12', 'December'),
    ], required=True, default=lambda self: str(date.today().month))

    year = fields.Integer(required=True, default=lambda self: date.today().year)

    @api.onchange('vehicle_type')
    def _onchange_vehicle_type(self):
        self.vehicle_id = False

    def action_open_logbook(self):
        self.ensure_one()
        month = int(self.month)
        year = self.year
        last_day = calendar.monthrange(year, month)[1]
        domain = [
            ('vehicle_type', '=', self.vehicle_type),
            ('vehicle_id', '=', self.vehicle_id.id),
            ('date', '>=', f'{year}-{month:02d}-01'),
            ('date', '<=', f'{year}-{month:02d}-{last_day:02d}'),
        ]
        name = 'Bus Logbook' if self.vehicle_type == 'bus' else 'Cab Logbook'
        return {
            'type': 'ir.actions.act_window',
            'name': f'{name} — {self.vehicle_id.name}',
            'res_model': 'fleet.logbook.entry',
            'view_mode': 'tree,form',
            'domain': domain,
            'context': {
                'default_vehicle_type': self.vehicle_type,
                'default_vehicle_id': self.vehicle_id.id,
            },
            'target': 'current',
        }
