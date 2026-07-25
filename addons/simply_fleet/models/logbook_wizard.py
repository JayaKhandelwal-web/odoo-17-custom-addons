from odoo import models, fields, api, _
from odoo.exceptions import UserError
from datetime import date


class SimplyFleetLogbookWizard(models.TransientModel):
    _name = 'simply.fleet.logbook.wizard'
    _description = 'Open / Create Vehicle Logbook'

    logbook_type_filter = fields.Selection([
        ('bus', 'Bus Logbook'),
        ('car', 'Car Logbook'),
    ], string='Logbook Type', default=False,
       help='Set by the menu button — filters vehicle list to matching type.')

    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        domain="[('logbook_type', '=', logbook_type_filter)] if logbook_type_filter else []",
    )
    month = fields.Selection([
        ('1', 'January'), ('2', 'February'), ('3', 'March'),
        ('4', 'April'), ('5', 'May'), ('6', 'June'),
        ('7', 'July'), ('8', 'August'), ('9', 'September'),
        ('10', 'October'), ('11', 'November'), ('12', 'December'),
    ], string='Month', required=True,
       default=lambda self: str(date.today().month))
    year = fields.Integer(
        string='Year',
        required=True,
        default=lambda self: date.today().year,
    )

    # Computed so the wizard can show the detected type as a hint
    detected_type = fields.Selection([
        ('bus', 'Bus Logbook'),
        ('car', 'Car Logbook'),
    ], string='Detected Type', compute='_compute_detected_type')

    @api.depends('vehicle_id')
    def _compute_detected_type(self):
        for rec in self:
            rec.detected_type = rec._get_logbook_type()

    def _get_logbook_type(self):
        """Return 'bus' if the vehicle's type has 'bus' in name/code, else 'car'."""
        v = self.vehicle_id
        if v and v.vehicle_type_id:
            code = (v.vehicle_type_id.code or '').lower()
            name = (v.vehicle_type_id.name or '').lower()
            if 'bus' in code or 'bus' in name:
                return 'bus'
        return 'car'

    def action_open_logbook(self):
        self.ensure_one()

        if self.year < 2000 or self.year > 2100:
            raise UserError(_("Please enter a valid year (2000–2100)."))

        logbook_type = self._get_logbook_type()
        Logbook = self.env['simply.fleet.logbook']

        # Find existing or create new logbook
        logbook = Logbook.search([
            ('vehicle_id', '=', self.vehicle_id.id),
            ('month', '=', self.month),
            ('year', '=', self.year),
        ], limit=1)

        if not logbook:
            logbook = Logbook.create({
                'vehicle_id': self.vehicle_id.id,
                'month': self.month,
                'year': self.year,
                'logbook_type': logbook_type,
            })

        # Generate missing daily rows
        logbook.action_generate_lines()

        # Pick the right form view
        if logbook.logbook_type == 'bus':
            view_id = self.env.ref('simply_fleet.view_simply_fleet_logbook_form_bus').id
        else:
            view_id = self.env.ref('simply_fleet.view_simply_fleet_logbook_form_car').id

        return {
            'type': 'ir.actions.act_window',
            'name': logbook.name,
            'res_model': 'simply.fleet.logbook',
            'res_id': logbook.id,
            'view_mode': 'form',
            'view_id': view_id,
            'target': 'current',
        }
