from odoo import models, fields, api, _
from odoo.exceptions import ValidationError, AccessError
import json
from datetime import date, datetime, time
import logging

_logger = logging.getLogger(__name__)

class VehicleType(models.Model):
    _name = 'simply.fleet.vehicle.type'
    _description = 'Vehicle Type'
    _order = 'sequence, name'

    name = fields.Char(string='Type Name', required=True)
    code = fields.Char(string='Code', required=True)
    description = fields.Text(string='Description')
    active = fields.Boolean(default=True)
    sequence = fields.Integer(default=10)
    
    def _compute_vehicle_count(self):
        for record in self:
            record.vehicle_count = self.env['simply.fleet.vehicle'].search_count([
                ('vehicle_type_id', '=', record.id)
            ])
    
    vehicle_count = fields.Integer(
        string='Vehicle Count',
        compute='_compute_vehicle_count'
    )

    _sql_constraints = [
        ('code_uniq', 'unique (code)', 'Vehicle Type Code must be unique!')
    ]

    def action_view_vehicles(self):
        """Action to view vehicles of this type."""
        self.ensure_one()
        return {
            'type': 'ir.actions.act_window',
            'name': 'Vehicles',
            'res_model': 'simply.fleet.vehicle',
            'view_mode': 'tree,form',
            'domain': [('vehicle_type_id', '=', self.id)],
            'context': {'default_vehicle_type_id': self.id}
        }

class VehicleGroup(models.Model):
    _name = 'simply.fleet.vehicle.group'
    _description = 'Vehicle Group'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'name'

    name = fields.Char(string='Group Name', required=True, tracking=True)
    ref = fields.Char(string='Reference', readonly=True, copy=False)
    description = fields.Text(string='Description')
    parent_id = fields.Many2one(
        'simply.fleet.vehicle.group',
        string='Parent Group',
        tracking=True,
        help='Parent group this group belongs to, for grouping groups hierarchically'
    )
    active = fields.Boolean(default=True)
    notes = fields.Text(string='Notes')
    vehicle_count = fields.Integer(string='Vehicle Count', compute='_compute_vehicle_count')
    vehicle_ids = fields.One2many('simply.fleet.vehicle', 'group_id', string='Vehicles')
    assigned_user_ids = fields.Many2many(
        'res.users', 'simply_fleet_group_assigned_user_rel', 'group_id', 'user_id',
        string='Assigned Users',
        help='Users assigned to this whole group: they also get every asset added to the group later.')

    fleet_manager_ids = fields.Many2many(
        'hr.employee',
        'fleet_manager_group_rel',
        'vehicle_group_id',
        'employee_id',
        string='Fleet Managers',
        domain=[('is_fleet_manager', '=', True)],
        tracking=True,
        help='Managers responsible for this vehicle group'
    )

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get('ref'):
                vals['ref'] = self.env['ir.sequence'].next_by_code('simply.fleet.vehicle.group')
        return super().create(vals_list)

    @api.depends('vehicle_ids')
    def _compute_vehicle_count(self):
        for group in self:
            group.vehicle_count = len(group.vehicle_ids)

    def action_view_vehicles(self):
        """Action to view vehicles in this group."""
        self.ensure_one()
        return {
            'type': 'ir.actions.act_window',
            'name': 'Vehicles',
            'res_model': 'simply.fleet.vehicle',
            'view_mode': 'tree,form',
            'domain': [('group_id', '=', self.id)],
            'context': {'default_group_id': self.id}
        }

class Vehicle(models.Model):
    _name = 'simply.fleet.vehicle'
    _description = 'Vehicle Information'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'name'

    # Basic Information
    name = fields.Char(string='Vehicle Name', required=True, tracking=True)
    image_1920 = fields.Image(string='Photo', max_width=1920, max_height=1920)
    license_number = fields.Char(string='License #', tracking=True)
    purchase_price = fields.Float(string='Purchase Price', tracking=True)
    primary_meter = fields.Selection([
        ('km', 'Kilometers'),
        ('miles', 'Miles'),
        ('hours', 'Hours'),
    ], string='Primary Meter', default='km', tracking=True)
    vehicle_root = fields.Char(string='Vehicle Root', tracking=True, help='Vehicle root identifier')
    vehicle_type_id = fields.Many2one(
        'simply.fleet.vehicle.type',
        string='Vehicle Type',
        required=True,
        tracking=True,
        help='Type of the vehicle'
    )
    ref = fields.Char(string='Reference', readonly=True, copy=False)
    model = fields.Char(string='Model', tracking=True)
    brand = fields.Char(string='Brand', tracking=True)
    year = fields.Integer(string='Year')
    chassis_number = fields.Char(string='Chassis Number')
    color = fields.Char(string='Color')
    active = fields.Boolean(default=True)
    notes = fields.Text(string='Notes')
    asset_condition = fields.Selection([
        ('good', 'Good'),
        ('fair', 'Fair'),
        ('poor', 'Poor'),
        ('unserviceable', 'Unserviceable'),
    ], string='Asset Condition', tracking=True)
    recommend_maintenance_schedule = fields.Boolean(
        string='Recommend Maintenance Schedule',
        help='Recommend a maintenance schedule for this vehicle based on its '
             'make, model, vehicle type and year.',
    )
    
    # Group and Management
    group_id = fields.Many2one(
        'simply.fleet.vehicle.group', 
        string='Vehicle Group', 
        tracking=True,
        help='Group this vehicle belongs to'
    )
    group_ref = fields.Char(
        related='group_id.ref', 
        string='Group Reference', 
        store=True, 
        readonly=True
    )
    fleet_manager_ids = fields.Many2many(
        related='group_id.fleet_manager_ids',
        string='Fleet Managers',
        readonly=True,
        help='Fleet Managers responsible for this vehicle'
    )
    assigned_user_ids = fields.Many2many(
        'res.users',
        'simply_fleet_vehicle_assigned_user_rel',
        'vehicle_id',
        'user_id',
        string='Assigned Users',
        help='Users who have access to this vehicle'
    )
    driver_id = fields.Many2one(
        'hr.employee',
        string='Driver',
        tracking=True,
        domain=[('job_title', 'ilike', 'driver')],
        help='Assigned driver for this vehicle'
    )
    
    # Helper field - NEW ADDITION
    helper_id = fields.Many2one(
        'hr.employee',
        string='Helper',
        tracking=True,
        domain=[('job_title', 'ilike', 'helper')],
        help='Helper assigned to this vehicle'
    )
    
    # Show helper field - NEW ADDITION
    show_helper = fields.Boolean(
        string='Show Helper',
        compute='_compute_show_helper',
        store=True,
    )

    # Logbook type - used to filter vehicles in logbook wizards
    logbook_type = fields.Selection([
        ('bus', 'Bus Logbook'),
        ('car', 'Car Logbook'),
    ], string='Logbook Type',
       compute='_compute_logbook_type',
       store=True,
       help='Auto-detected: Bus if vehicle type has "bus" in name/code, else Car.')
    
    @api.depends('vehicle_type_id')
    def _compute_logbook_type(self):
        for rec in self:
            if rec.vehicle_type_id and (
                'bus' in (rec.vehicle_type_id.code or '').lower() or
                'bus' in (rec.vehicle_type_id.name or '').lower()
            ):
                rec.logbook_type = 'bus'
            else:
                rec.logbook_type = 'car'

    # Compute method for show_helper - NEW ADDITION
    @api.depends('vehicle_type_id')
    def _compute_show_helper(self):
        """Determine whether to show the helper field based on vehicle type"""
        for record in self:
            # Check if vehicle type has 'bus' in name or code (case insensitive)
            if record.vehicle_type_id and (
                (record.vehicle_type_id.code and 'bus' in record.vehicle_type_id.code.lower()) or
                (record.vehicle_type_id.name and 'bus' in record.vehicle_type_id.name.lower())
            ):
                record.show_helper = True
                _logger.info("Setting show_helper to True for vehicle %s with type %s", 
                            record.name, record.vehicle_type_id.name)
            else:
                record.show_helper = False
                _logger.info("Setting show_helper to False for vehicle %s with type %s", 
                            record.name, record.vehicle_type_id.name)
                # Clear the helper when vehicle type is not bus
                if record.helper_id:
                    record.helper_id = False
    
    # Debug onchange method - NEW ADDITION
    @api.onchange('vehicle_type_id')
    def _onchange_vehicle_type(self):
        """Debug helper to see what's happening with vehicle type"""
        if self.vehicle_type_id:
            # Log the vehicle type information for debugging
            _logger.info("Vehicle Type Selected: %s (code: %s)", 
                        self.vehicle_type_id.name, 
                        self.vehicle_type_id.code)
            # Force recompute of show_helper
            self._compute_show_helper()

    # Odometer and Fuel Information
    initial_odometer = fields.Float(
        string='Initial Odometer',
        tracking=True,
        help='Initial odometer reading when the vehicle was added to the fleet'
    )
    odometer_manual = fields.Float(
        string='Manual Odometer',
        help='Odometer reading entered by hand on the vehicle form. Competes with '
             'fuel-log and mileage readings by date.'
    )
    odometer_manual_date = fields.Datetime(
        string='Manual Odometer Date',
        help='When the manual odometer reading was entered.'
    )
    fuel_log_ids = fields.One2many('simply.fleet.fuel.log', 'vehicle_id', string='Fuel Logs')
    mileage_ids = fields.One2many('simply.fleet.mileage', 'vehicle_id', string='Mileage Records')
    document_ids = fields.One2many('simply.fleet.document', 'vehicle_id', string='Documents')
    current_odometer = fields.Float(
        string='Current Odometer',
        compute='_compute_current_odometer',
        store=True,
        group_operator=None,
        help='Latest-dated reading among fuel logs, mileage records and the manual '
             'override (ties: higher value). Falls back to the initial odometer.'
    )
    sf_status_rank = fields.Integer(
        string='Status Rank', compute='_compute_sf_status_rank', store=True,
        help='Sort key for the Status column: Active in service 0, Active out of service 1, Inactive 2.')
    sf_operational_rank = fields.Integer(
        string='Operational Status Rank', compute='_compute_sf_status_rank', store=True,
        help='Sort key for the Operational Status column: In Service 0, Out of Service 1, Inactive 2.')
    fuel_type = fields.Selection([
        ('petrol', 'Petrol'),
        ('diesel', 'Diesel'),
        ('cng', 'CNG'),
        ('electric', 'Electric'),
        ('hybrid', 'Hybrid'),
        ('lpg', 'LPG'),
        ('other', 'Other'),
    ], string='Primary Fuel Type', tracking=True, help='Primary fuel type used by the vehicle')
    dual_fuel = fields.Boolean(
        string='Dual Fuel',
        tracking=True,
        help='Enable if this vehicle runs on two fuel types (e.g. Petrol + LPG)'
    )
    has_def = fields.Boolean(
        string='Uses DEF/AdBlue',
        tracking=True,
        help='Enable if this diesel vehicle uses DEF/AdBlue (SCR system)'
    )
    fuel_type_secondary = fields.Selection([
        ('petrol', 'Petrol'),
        ('diesel', 'Diesel'),
        ('cng', 'CNG'),
        ('electric', 'Electric'),
        ('hybrid', 'Hybrid'),
        ('lpg', 'LPG'),
        ('other', 'Other'),
    ], string='Secondary Fuel Type', tracking=True, help='Secondary fuel type for dual-fuel vehicles (e.g. CNG alongside Petrol)')
    average_mileage = fields.Float(
        string='Set the mileage',
        help='Average mileage value in km/l or MPG',
        tracking=True
    )
    min_mileage = fields.Float(
    	string='Min Mileage',
    	help='Minimum expected mileage value in km/l or MPG',
    	tracking=True
    )

    max_mileage = fields.Float(
    	string='Max Mileage',
    	help='Maximum expected mileage value in km/l or MPG',
    	tracking=True
    )
    fuel_tank_capacity = fields.Char(
        string='Fuel Tank Capacity',
        required=True,
        tracking=True,
        help='Total fuel tank capacity'
    )
    fuel_tank_capacity_secondary = fields.Char(
        string='Secondary Fuel Tank Capacity',
        tracking=True,
        help='Tank capacity of the secondary fuel of a dual-fuel vehicle (e.g. the CNG tank of a Petrol + CNG vehicle)'
    )

    # Vehicle Specifications tab (dimensions / tires / fluids / custom specs)
    spec_width = fields.Char(string='Width')
    spec_height = fields.Char(string='Height')
    spec_length = fields.Char(string='Length')
    spec_weight = fields.Char(string='Weight')
    spec_cargo_volume = fields.Char(string='Cargo Volume')
    spec_max_payload = fields.Char(string='Max Payload')
    front_tire_info = fields.Char(string='Front Tire Info')
    front_tire_psi = fields.Float(string='Front Tire PSI')
    rear_tire_info = fields.Char(string='Rear Tire Info')
    rear_tire_psi = fields.Float(string='Rear Tire PSI')
    fuel_quality = fields.Char(string='Fuel Quality')
    oil = fields.Char(string='Oil')
    oil_capacity = fields.Char(string='Oil Capacity')
    custom_specs = fields.Text(string='Custom Specifications', help='JSON-encoded list of {name, value} pairs')

    custom_specs_display = fields.Char(
        string='Custom Specifications (text)',
        compute='_compute_custom_specs_display',
        store=True,
    )
    vehicle_type_name = fields.Char(
        related='vehicle_type_id.name', string='Vehicle Type Name', store=True, readonly=True,
    )

    average_efficiency = fields.Float(
        string='Average Fuel Efficiency (km/l)',
        compute='_compute_average_efficiency',
        store=True,
        help='Average fuel efficiency based on fuel logs'
    )

    # Status
    state = fields.Selection([
        ('active', 'Active'),
        ('maintenance', 'In Maintenance'),
        ('inactive', 'Inactive')
    ], string='Status', default='active', tracking=True)

    # Inspection Related Fields
    inspection_count = fields.Integer(
        compute='_compute_inspection_count',
        string='Inspections'
    )
    last_inspection_date = fields.Date(
        string='Last Inspection Date',
        compute='_compute_last_inspection',
        store=True
    )
    next_inspection_date = fields.Date(
        string='Next Scheduled Inspection',
        compute='_compute_next_inspection'
    )
    inspection_schedule_ids = fields.Many2many(
        'simply.fleet.inspection.schedule',
        'vehicle_inspection_schedule_rel',
        'vehicle_id',
        'schedule_id',
        string='Inspection Schedules'
    )
    last_inspection_odometer = fields.Float(
        string='Last Inspection Odometer',
        help='Odometer reading at last inspection'
    )

    # Counter fields for smart buttons
    document_count = fields.Integer(compute='_compute_document_count', string='Documents')
    fuel_log_count = fields.Integer(compute='_compute_fuel_log_count', string='Fuel Logs')
    battery_count = fields.Integer(compute='_compute_battery_count', string='Batteries')
    tyre_count = fields.Integer(compute='_compute_tyre_count', string='Tyres')
    active_tyre_count = fields.Integer(compute='_compute_tyre_count', string='Active Tyres')
    camera_count = fields.Integer(compute='_compute_camera_count', string='Cameras')
    asset_count = fields.Integer(compute='_compute_asset_count', string='Assets')
    image_count = fields.Integer(compute='_compute_image_count', string='Images')

    # Related Models
    asset_ids = fields.One2many(
        'simply.fleet.vehicle.asset',
        'vehicle_id',
        string='Assets',
        tracking=True
    )
    
    # Battery Information
    current_battery_id = fields.Many2one(
        'simply.fleet.battery',
        string='Current Battery',
        compute='_compute_current_battery',
        store=True
    )
    battery_health = fields.Float(
        related='current_battery_id.health_percentage',
        string='Current Battery Health',
        readonly=True
    )
    last_battery_maintenance_date = fields.Date(
        related='current_battery_id.last_inspection_date',
        string='Last Battery Inspection',
        readonly=True
    )

    # Compute Methods
    @api.depends('fuel_log_count')
    def _compute_average_efficiency(self):
        for record in self:
            fuel_logs = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', record.id),
                ('mileage', '>', 0)
            ])
            if fuel_logs:
                total_efficiency = sum(log.mileage for log in fuel_logs)
                record.average_efficiency = total_efficiency / len(fuel_logs)
            else:
                record.average_efficiency = 0.0

    def _compute_inspection_count(self):
        for record in self:
            record.inspection_count = self.env['simply.fleet.vehicle.inspection'].search_count([
                ('vehicle_id', '=', record.id)
            ])

    @api.depends('inspection_count')
    def _compute_last_inspection(self):
        for record in self:
            last_inspection = self.env['simply.fleet.vehicle.inspection'].search([
                ('vehicle_id', '=', record.id),
                ('state', 'in', ['completed', 'failed'])
            ], limit=1, order='inspection_date desc')
            record.last_inspection_date = last_inspection.inspection_date.date() if last_inspection else False

    def _compute_next_inspection(self):
        for record in self:
            next_schedule = self.env['simply.fleet.inspection.schedule'].search([
                ('vehicle_ids', 'in', record.id),
                ('active', '=', True),
                ('next_execution_date', '!=', False)
            ], limit=1, order='next_execution_date asc')
            record.next_inspection_date = next_schedule.next_execution_date if next_schedule else False

    @api.depends(
        'initial_odometer', 'odometer_manual', 'odometer_manual_date',
        'fuel_log_ids.odometer', 'fuel_log_ids.datetime',
        'mileage_ids.end_km', 'mileage_ids.date',
    )
    def _compute_current_odometer(self):
        for rec in self:
            # (when, value) candidates; mileage records only carry a date, which counts as
            # 23:59:59 UTC of that day (a same-day mileage reading is later than a same-day fuel log)
            readings = [(l.datetime, l.odometer) for l in rec.fuel_log_ids
                        if l.odometer and l.odometer > 0 and l.datetime]
            readings += [(datetime.combine(m.date, time(23, 59, 59)), m.end_km) for m in rec.mileage_ids
                         if m.end_km and m.end_km > 0 and m.date]
            if rec.odometer_manual and rec.odometer_manual_date:
                readings.append((rec.odometer_manual_date, rec.odometer_manual))
            rec.current_odometer = max(readings)[1] if readings else (rec.initial_odometer or 0.0)

    @api.depends('active', 'state')
    def _compute_sf_status_rank(self):
        for rec in self:
            if not rec.active or rec.state == 'inactive':
                rank = 2
            else:
                rank = 1 if rec.state == 'maintenance' else 0
            rec.sf_status_rank = rank
            rec.sf_operational_rank = rank

    @api.depends('custom_specs')
    def _compute_custom_specs_display(self):
        for rec in self:
            parts = []
            try:
                data = json.loads(rec.custom_specs) if rec.custom_specs else []
            except (ValueError, TypeError):
                data = []
            if isinstance(data, list):
                for item in data:
                    if not isinstance(item, dict):
                        continue
                    name = str(item.get('name') or '').strip()
                    value = str(item.get('value') if item.get('value') is not None else '').strip()
                    if name or value:
                        parts.append('%s: %s' % (name, value))
            rec.custom_specs_display = '; '.join(parts)

    def _sf_status(self):
        """Status label shown in the listing: Inactive when archived or state=inactive."""
        self.ensure_one()
        return 'Inactive' if (not self.active or self.state == 'inactive') else 'Active'

    def _sf_operational_status(self):
        """Operational status label: '-' when Inactive, else In Service / Out of Service."""
        self.ensure_one()
        if self._sf_status() == 'Inactive':
            return '-'
        return 'Out of Service' if self.state == 'maintenance' else 'In Service'

    def _sf_odometer_unit(self):
        self.ensure_one()
        return {'km': 'Km', 'miles': 'Miles', 'hours': 'Hours'}.get(self.primary_meter or 'km', 'Km')

    def _compute_document_count(self):
        for record in self:
            record.document_count = self.env['simply.fleet.document'].search_count([
                ('vehicle_id', '=', record.id)
            ])

    def _compute_fuel_log_count(self):
        for record in self:
            record.fuel_log_count = self.env['simply.fleet.fuel.log'].search_count([
                ('vehicle_id', '=', record.id)
            ])
            
    def _compute_battery_count(self):
        for record in self:
            record.battery_count = self.env['simply.fleet.battery'].search_count([
                ('vehicle_id', '=', record.id)
            ])
            
    @api.depends('tyre_count')
    def _compute_tyre_count(self):
        for record in self:
            record.tyre_count = self.env['simply.fleet.tyre'].search_count([
                ('vehicle_id', '=', record.id)
            ])
            record.active_tyre_count = self.env['simply.fleet.tyre'].search_count([
                ('vehicle_id', '=', record.id),
                ('state', 'in', ['new', 'in_use']),
                ('active', '=', True)
            ])

    def _compute_camera_count(self):
        for record in self:
            record.camera_count = self.env['simply.fleet.camera'].search_count([
                ('vehicle_id', '=', record.id)
            ])

    def _compute_asset_count(self):
        for record in self:
            record.asset_count = self.env['simply.fleet.vehicle.asset'].search_count([
                ('vehicle_id', '=', record.id)
            ])
            
    def _compute_image_count(self):
        for record in self:
            record.image_count = self.env['simply.fleet.vehicle.image'].search_count([
                ('vehicle_id', '=', record.id)
            ])

    @api.depends('battery_count')
    def _compute_current_battery(self):
        for record in self:
            current_battery = self.env['simply.fleet.battery'].search([
                ('vehicle_id', '=', record.id),
                ('state', 'in', ['new', 'in_use']),
                ('active', '=', True)
            ], limit=1, order='installation_date desc')
            record.current_battery_id = current_battery.id if current_battery else False

    # CRUD Methods
    @api.model_create_multi
    @api.onchange('name')
    def _onchange_name_uppercase(self):
        if self.name:
            self.name = self.name.upper()

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name'):
                vals['name'] = vals['name'].upper()
            if not vals.get('ref'):
                vals['ref'] = self.env['ir.sequence'].next_by_code('simply.fleet.vehicle')
        records = super().create(vals_list)
        records.filtered('group_id')._sf_sync_group_users()
        return records

    def _sf_sync_group_users(self):
        """Users assigned to a whole group also get every asset that is (or
        later becomes) part of that group."""
        for rec in self:
            users = rec.group_id.assigned_user_ids
            missing = users - rec.assigned_user_ids
            if missing:
                rec.sudo().write({'assigned_user_ids': [(4, u.id) for u in missing]})

    @staticmethod
    def _sf_vehicle_key(value):
        """Vehicle number as compared for duplicates: spaces, dashes and case do not matter."""
        return ''.join(ch for ch in (value or '') if ch.isalnum()).upper()

    @api.constrains('name', 'chassis_number')
    def _check_no_duplicate_vehicle(self):
        """The same vehicle can never be added twice - whatever way it is entered (form, import,
        API) and even if the other copy is archived (Inactive). Spaces, dashes and capital
        letters are ignored, so "MP04 AB-1234" and "mp04ab1234" count as the same vehicle."""
        self.flush_recordset(['name', 'chassis_number'])
        cr = self.env.cr
        for rec in self:
            key = self._sf_vehicle_key(rec.name)
            if key:
                cr.execute("""
                    SELECT id, name, active FROM simply_fleet_vehicle
                     WHERE id != %s AND upper(regexp_replace(name, '[^A-Za-z0-9]', '', 'g')) = %s
                     LIMIT 1""", (rec.id, key))
                other = cr.fetchone()
                if other:
                    raise ValidationError(_(
                        "The vehicle %(name)s already exists%(archived)s. The same vehicle cannot be added twice - "
                        "please use the existing one.",
                        name=other[1], archived=_(" (it is Inactive - open the Vehicles list and set it Active)") if not other[2] else ''))
            chassis = self._sf_vehicle_key(rec.chassis_number)
            if chassis:
                cr.execute("""
                    SELECT id, name FROM simply_fleet_vehicle
                     WHERE id != %s AND upper(regexp_replace(chassis_number, '[^A-Za-z0-9]', '', 'g')) = %s
                     LIMIT 1""", (rec.id, chassis))
                other = cr.fetchone()
                if other:
                    raise ValidationError(_(
                        "The chassis number %(chassis)s already belongs to the vehicle %(name)s. "
                        "The same vehicle cannot be added twice.",
                        chassis=rec.chassis_number, name=other[1]))

    @api.constrains('dual_fuel', 'fuel_tank_capacity_secondary')
    def _check_dual_fuel_tank_capacities(self):
        """A dual-fuel vehicle has two tanks: both capacities must be entered."""
        for vehicle in self:
            if vehicle.dual_fuel and not (vehicle.fuel_tank_capacity_secondary or '').strip():
                raise ValidationError(_(
                    'Enter the fuel tank capacity of the secondary fuel as well: '
                    'a dual-fuel vehicle needs a capacity for each of its two fuels.'))

    @api.constrains('dual_fuel', 'fuel_type', 'fuel_type_secondary')
    def _check_dual_fuel_combination(self):
        """Dual fuel exists only for Petrol + CNG vehicles (Diesel can never be combined)."""
        for vehicle in self:
            if vehicle.dual_fuel or vehicle.fuel_type_secondary:
                if {vehicle.fuel_type, vehicle.fuel_type_secondary} != {'petrol', 'cng'}:
                    raise ValidationError(_(
                        'Dual fuel is only available for Petrol + CNG vehicles. '
                        'Set the primary fuel to Petrol and the secondary fuel to CNG (or the reverse); '
                        'a Diesel vehicle cannot be dual fuel.'))

    def write(self, vals):
        if vals.get('name'):
            vals['name'] = vals['name'].upper()
        # Only an Admin can make a vehicle active or inactive (re-saving a vehicle
        # with its status unchanged is fine for everyone).
        if 'active' in vals and not self.env.su and not self.env.user.has_group('base.group_system'):
            if any(rec.active != bool(vals['active']) for rec in self):
                raise AccessError(_('Only an Admin can make a vehicle active or inactive.'))
        result = super().write(vals)
        if 'group_id' in vals:
            self.filtered('group_id')._sf_sync_group_users()
        if {'dual_fuel', 'fuel_type', 'fuel_type_secondary'} & set(vals):
            # Efficiency is per fuel for dual-fuel vehicles: rewrite the stored chain
            for vehicle in self:
                self.env['simply.fleet.fuel.log']._update_chronological_chain(vehicle.id)
        if 'fuel_type' in vals:
            for vehicle in self:
                # Only mass-update existing logs for single-fuel vehicles.
                # Dual-fuel vehicles track fuel type per log entry.
                if vehicle.fuel_type_secondary:
                    continue
                # sudo reason: this is the vehicle's own fuel-type change being carried to its
                # fill-ups; the person changing the vehicle may not be allowed to edit fill-ups.
                fuel_logs = self.env['simply.fleet.fuel.log'].sudo().search([
                    ('vehicle_id', '=', vehicle.id)
                ])
                if fuel_logs:
                    fuel_logs.write({'fuel_type': vehicle.fuel_type})
        return result

    # Action Methods
    def action_view_documents(self):
        self.ensure_one()
        return {
            'name': 'Vehicle Documents',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.document',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }

    def action_view_fuel_logs(self):
        self.ensure_one()
        return {
            'name': 'Fuel Logs',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.fuel.log',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }
        
    def action_view_batteries(self):
        self.ensure_one()
        return {
            'name': 'Batteries',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.battery',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }
        
    def action_view_tyres(self):
        self.ensure_one()
        action = self.env.ref('simply_fleet.action_simply_fleet_tyre').read()[0]
        action.update({
            'domain': [('vehicle_id', '=', self.id)],
            'context': {
                'default_vehicle_id': self.id,
                'search_default_active': 1,
            },
            'name': f'Tyres - {self.name}',
            'target': 'current',
        })
        return action

    def action_view_cameras(self):
        self.ensure_one()
        return {
            'name': 'Cameras',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.camera',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }

    def action_view_assets(self):
        self.ensure_one()
        return {
            'name': 'Vehicle Assets',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.vehicle.asset',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }
        
    def action_view_images(self):
        self.ensure_one()
        return {
            'name': 'Vehicle Images',
            'type': 'ir.actions.act_window',
            'view_mode': 'kanban,tree,form',
            'res_model': 'simply.fleet.vehicle.image',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }

    def action_view_inspections(self):
        self.ensure_one()
        return {
            'name': 'Vehicle Inspections',
            'type': 'ir.actions.act_window',
            'view_mode': 'tree,form',
            'res_model': 'simply.fleet.vehicle.inspection',
            'domain': [('vehicle_id', '=', self.id)],
            'context': {'default_vehicle_id': self.id},
        }

    def action_schedule_inspection(self):
        """Quick action to schedule a new inspection"""
        self.ensure_one()
        return {
            'name': 'Schedule Inspection',
            'type': 'ir.actions.act_window',
            'view_mode': 'form',
            'res_model': 'simply.fleet.vehicle.inspection',
            'context': {
                'default_vehicle_id': self.id,
                'default_odometer': self.current_odometer,
            },
            'target': 'new',
        }

    def check_inspection_schedule(self):
        """Check if vehicle needs inspection based on schedules"""
        self.ensure_one()
        schedules = self.inspection_schedule_ids.filtered(lambda s: s.active)
        for schedule in schedules:
            if schedule.schedule_type in ['time', 'both']:
                if schedule.next_execution_date and schedule.next_execution_date <= fields.Date.today():
                    self._create_inspection_activity(schedule)
            
            if schedule.schedule_type in ['mileage', 'both']:
                if schedule.mileage_interval and (self.current_odometer - (self.last_inspection_odometer or 0)) >= schedule.mileage_interval:
                    self._create_inspection_activity(schedule)

    def _create_inspection_activity(self, schedule):
        """Create activity for due inspection"""
        activity_type_id = self.env.ref('mail.mail_activity_data_todo').id
        self.activity_schedule(
            'mail.mail_activity_data_todo',
            note=f'Inspection due based on {schedule.name}',
            summary='Vehicle Inspection Required',
            user_id=self.env.user.id
        )

    def check_tyre_status(self):
        """Check tyre status and create activities for issues."""
        self.ensure_one()
        TyreModel = self.env['simply.fleet.tyre']
        
        # Check for worn tyres
        worn_tyres = TyreModel.search([
            ('vehicle_id', '=', self.id),
            ('state', '=', 'in_use'),
            ('current_tread_depth', '<', 2.0)  # Warning threshold
        ])
        
        if worn_tyres:
            # Create activity for worn tyres
            self.activity_schedule(
                'mail.mail_activity_data_todo',
                summary=f'Worn Tyres Need Attention',
                note=f'The following tyres have low tread depth: {", ".join(worn_tyres.mapped("name"))}',
                user_id=self.env.user.id
            )

        return True

    def action_check_maintenance_needs(self):
        """Check all maintenance needs for the vehicle"""
        self.ensure_one()
        
        # Check inspection schedules
        self.check_inspection_schedule()
        
        # Check tyre status
        self.check_tyre_status()
        
        # Check battery health
        if self.battery_health and self.battery_health < 70:  # Warning threshold
            self.activity_schedule(
                'mail.mail_activity_data_todo',
                summary='Low Battery Health',
                note=f'Battery health is at {self.battery_health}%. Consider replacement.',
                user_id=self.env.user.id
            )

        return True
