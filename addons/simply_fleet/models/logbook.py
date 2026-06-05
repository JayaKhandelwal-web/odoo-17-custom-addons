from odoo import models, fields, api
from datetime import date
import calendar


class SimplyFleetLogbook(models.Model):
    _name = 'simply.fleet.logbook'
    _description = 'Vehicle Logbook'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'year desc, month desc, vehicle_id'

    name = fields.Char(
        string='Logbook',
        compute='_compute_name',
        store=True,
    )
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        tracking=True,
        ondelete='cascade',
    )
    logbook_type = fields.Selection([
        ('bus', 'Bus Logbook'),
        ('car', 'Car Logbook'),
    ], string='Logbook Type', required=True, default='car',
       readonly=True, tracking=True,
       help='Auto-detected from vehicle type. Bus vehicles get Bus Logbook, all others get Car Logbook.')

    month = fields.Selection([
        ('1', 'January'), ('2', 'February'), ('3', 'March'),
        ('4', 'April'), ('5', 'May'), ('6', 'June'),
        ('7', 'July'), ('8', 'August'), ('9', 'September'),
        ('10', 'October'), ('11', 'November'), ('12', 'December'),
    ], string='Month', required=True, tracking=True)
    year = fields.Integer(string='Year', required=True, tracking=True,
                          default=lambda self: date.today().year)

    state = fields.Selection([
        ('draft', 'Draft'),
        ('confirmed', 'Confirmed'),
    ], string='Status', default='draft', tracking=True)

    logbook_line_ids = fields.One2many(
        'simply.fleet.logbook.line',
        'logbook_id',
        string='Daily Entries',
    )

    total_km = fields.Float(
        string='Total KM',
        compute='_compute_totals',
        store=True,
    )
    total_trips = fields.Integer(
        string='Total Trips',
        compute='_compute_totals',
        store=True,
        help='Sum of all trips made (Bus) or days with KM entries (Car)',
    )
    driver_id = fields.Many2one(
        related='vehicle_id.driver_id',
        string='Default Driver',
        readonly=True,
    )

    _sql_constraints = [
        ('unique_vehicle_month_year',
         'unique(vehicle_id, month, year)',
         'A logbook already exists for this vehicle and month/year!'),
    ]

    @api.depends('vehicle_id', 'month', 'year', 'logbook_type')
    def _compute_name(self):
        month_names = {
            '1': 'January', '2': 'February', '3': 'March',
            '4': 'April', '5': 'May', '6': 'June',
            '7': 'July', '8': 'August', '9': 'September',
            '10': 'October', '11': 'November', '12': 'December',
        }
        type_label = {'bus': 'Bus Logbook', 'car': 'Car Logbook'}
        for rec in self:
            if rec.vehicle_id and rec.month and rec.year:
                ltype = type_label.get(rec.logbook_type, 'Logbook')
                rec.name = (
                    f"{ltype} – {rec.vehicle_id.name} – "
                    f"{month_names.get(rec.month, '')} {rec.year}"
                )
            else:
                rec.name = "New Logbook"

    @api.depends('logbook_line_ids.total_km', 'logbook_line_ids.total_trip')
    def _compute_totals(self):
        for rec in self:
            lines = rec.logbook_line_ids
            rec.total_km = sum(l.total_km for l in lines)
            if rec.logbook_type == 'bus':
                rec.total_trips = sum(l.total_trip for l in lines)
            else:
                rec.total_trips = len(lines.filtered(lambda l: l.total_km > 0))

    def action_confirm(self):
        self.state = 'confirmed'

    def action_reset_draft(self):
        self.state = 'draft'

    def action_generate_lines(self):
        """(Re)generate one line per day for the chosen month/year."""
        self.ensure_one()
        month_int = int(self.month)
        days_in_month = calendar.monthrange(self.year, month_int)[1]

        existing_dates = set(self.logbook_line_ids.mapped('date'))

        # For bus: carry forward the last running_km as default
        last_line = self.logbook_line_ids.sorted('date', reverse=True)[:1]
        default_running_km = last_line.running_km if last_line else 0.0

        vals_list = []
        for day in range(1, days_in_month + 1):
            d = date(self.year, month_int, day)
            if d not in existing_dates:
                v = {'logbook_id': self.id, 'date': d}
                if self.logbook_type == 'bus':
                    v['running_km'] = default_running_km
                vals_list.append(v)
        if vals_list:
            self.env['simply.fleet.logbook.line'].create(vals_list)

    def action_open_lines(self):
        """Open logbook lines for this logbook (used by stat buttons)."""
        self.ensure_one()
        return {
            'type': 'ir.actions.act_window',
            'name': 'Logbook Entries',
            'res_model': 'simply.fleet.logbook.line',
            'view_mode': 'tree',
            'domain': [('logbook_id', '=', self.id)],
            'context': {'default_logbook_id': self.id},
        }

    def action_quick_add_entry(self):
        """Open the quick-add entry dialog (type-aware)."""
        self.ensure_one()
        last_line = self.logbook_line_ids.sorted('date', reverse=True)[:1]
        ctx = {
            'default_logbook_id': self.id,
            'default_logbook_type': self.logbook_type,
        }
        if self.logbook_type == 'bus':
            ctx['default_running_km'] = last_line.running_km if last_line else 0.0
            view_ref = 'simply_fleet.view_simply_fleet_logbook_entry_wizard_bus'
        else:
            ctx['default_start_km'] = last_line.end_km if last_line else 0.0
            view_ref = 'simply_fleet.view_simply_fleet_logbook_entry_wizard_car'

        return {
            'type': 'ir.actions.act_window',
            'name': 'New Logbook Entry',
            'res_model': 'simply.fleet.logbook.entry.wizard',
            'view_mode': 'form',
            'view_id': self.env.ref(view_ref).id,
            'target': 'new',
            'context': ctx,
        }


class SimplyFleetLogbookLine(models.Model):
    _name = 'simply.fleet.logbook.line'
    _description = 'Logbook Daily Entry'
    _order = 'date asc'

    logbook_id = fields.Many2one(
        'simply.fleet.logbook',
        string='Logbook',
        required=True,
        ondelete='cascade',
    )
    logbook_type = fields.Selection(
        related='logbook_id.logbook_type',
        string='Logbook Type',
        store=True,
        readonly=True,
    )
    date = fields.Date(string='Date', required=True)
    day_name = fields.Char(
        string='Day',
        compute='_compute_day_name',
        store=True,
    )

    # ── BUS fields ─────────────────────────────────────────────────
    running_km = fields.Float(
        string='Running K.M.',
        digits=(10, 1),
        help='Distance covered per single trip/route',
    )
    total_trip = fields.Integer(
        string='Total Trip',
        default=0,
        help='Number of trips made on this day',
    )

    # ── CAR fields ─────────────────────────────────────────────────
    driver_id = fields.Many2one(
        'hr.employee',
        string='Driver',
    )
    from_location = fields.Char(string='From')
    to_location = fields.Char(string='To')
    purpose = fields.Char(string='Purpose')
    start_km = fields.Float(string='Opening K.M.', digits=(10, 1))
    end_km = fields.Float(string='Closing K.M.', digits=(10, 1))

    # ── COMMON ─────────────────────────────────────────────────────
    total_km = fields.Float(
        string='Total K.M.',
        compute='_compute_total_km',
        store=True,
        digits=(10, 1),
    )
    remarks = fields.Char(string='Remarks')

    @api.depends('date')
    def _compute_day_name(self):
        for rec in self:
            rec.day_name = rec.date.strftime('%A').upper() if rec.date else ''

    @api.depends(
        'running_km', 'total_trip',
        'start_km', 'end_km',
        'logbook_id.logbook_type',
    )
    def _compute_total_km(self):
        for rec in self:
            if rec.logbook_id.logbook_type == 'bus':
                rec.total_km = (rec.running_km or 0.0) * (rec.total_trip or 0)
            else:
                diff = (rec.end_km or 0.0) - (rec.start_km or 0.0)
                rec.total_km = max(diff, 0.0)
