from odoo import models, fields, api, _
from odoo.exceptions import UserError, ValidationError, AccessError
from datetime import datetime, timedelta
from .fuel_log_audit import ALLOW_ADMIN_FUEL_LOG_DELETE
import pytz
import logging

_logger = logging.getLogger(__name__)

class SimplyFleetFuelLog(models.Model):
    _name = 'simply.fleet.fuel.log'
    _description = 'Fuel Log'
    _inherit = ['mail.thread']  # Removed 'mail.activity.mixin' to disable activities
    _order = 'datetime desc, id desc'  # Changed from 'date desc' to 'datetime desc'

    _sql_constraints = [
        ('name_unique', 'unique(name)', 'Fuel log reference must be unique!')
    ]

    name = fields.Char(string='Reference', readonly=True, copy=False)
    vehicle_root = fields.Char(related='vehicle_id.vehicle_root', string='Vehicle Root', readonly=True, store=True)
    vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Vehicle',
        required=True,
        tracking=True,
        ondelete='restrict',
        index=True
    )

    # Add new field to get vehicle type code
    vehicle_type_code = fields.Char(
        string='Vehicle Type Code',
        compute='_compute_vehicle_type_code',
        store=True,
        help='Code of the vehicle type (bus, car, etc.) for icon display'
    )

    vehicle_fuel_type_secondary = fields.Selection([
        ('petrol', 'Petrol'),
        ('diesel', 'Diesel'),
        ('cng', 'CNG'),
        ('electric', 'Electric'),
        ('hybrid', 'Hybrid'),
        ('lpg', 'LPG'),
        ('other', 'Other'),
    ], string='Vehicle Secondary Fuel', related='vehicle_id.fuel_type_secondary', store=True)

    is_dual_fuel_vehicle = fields.Boolean(
        string='Dual Fuel Vehicle',
        compute='_compute_is_dual_fuel_vehicle',
        store=True,
    )

    # Add related fields for vehicle min and max mileage
    vehicle_min_mileage = fields.Float(
        string='Min Mileage',
        related='vehicle_id.min_mileage',
        store=True
    )

    vehicle_max_mileage = fields.Float(
        string='Max Mileage',
        related='vehicle_id.max_mileage',
        store=True
    )

    # Add Currency Field
    currency_id = fields.Many2one(
        'res.currency',
        string='Currency',
        default=lambda self: self.env.company.currency_id.id,
        required=True
    )

    # Add DateTime field for date and time
    datetime = fields.Datetime(
        string='Date & Time',
        required=True,
        default=fields.Datetime.now,  # Auto-selects current date and time
        tracking=True
    )

    # Keep date field as computed for compatibility
    date = fields.Date(
        string='Date',
        compute='_compute_date',
        store=True,
        tracking=True
    )
    # Add datetime_display field
    datetime_display = fields.Char(
        string='Formatted Date & Time',
        compute='_compute_display_date',
        store=True,
        help='Formatted datetime for display purposes'
    )

    # Add display date computed field
    display_date = fields.Date(
        string='Display Date',
        compute='_compute_display_date',
        store=True
    )
    time_display = fields.Char(
        string='Time',
        compute='_compute_time_display',
        store=True,
        help='Time portion of the datetime field'
    )

    show_transaction_type = fields.Boolean(
        compute='_compute_show_transaction_type',
        store=True
    )

    is_fleet_manager = fields.Boolean(
        string='Is Fleet Manager',
        compute='_compute_is_fleet_manager',
        store=False,
    )

    @api.depends_context('uid')
    def _compute_is_fleet_manager(self):
        is_manager = self.env.user.has_group('simply_fleet.group_simply_fleet_manager')
        for record in self:
            record.is_fleet_manager = is_manager

    transaction_type_id = fields.Many2one(
        'simply.fleet.transaction.type',
        string='Transaction Type',
        ondelete='restrict',
        tracking=True
    )

    card_number = fields.Char(string='Card Number (Last 4 digits)', size=4, tracking=True)

    fuel_brand = fields.Char(string='Fuel Brand', tracking=True)

    filling_station = fields.Char(string='Filling Station', tracking=True)

    octane = fields.Char(string='Octane', tracking=True)

    missed_previous_fillup = fields.Boolean(
        string='Missed Previous Fill Up',
        tracking=True,
        help='Select this option when you have missed recording one or more of your previous fill ups.'
    )

    attachment_ids = fields.Many2many(
        'ir.attachment',
        'fleet_fuel_log_attachment_rel',
        'fuel_log_id',
        'attachment_id',
        string='Attachments'
    )

    created_by = fields.Many2one(
        'res.users',
        string='Created By',
        readonly=True,
        default=lambda self: self.env.user.id,
        ondelete='restrict',
        tracking=True
    )

    previous_odometer = fields.Float(
        string='Previous Odometer',
        compute='_compute_previous_odometer',
        store=True,
        tracking=True
    )

    distance_travelled = fields.Float(
        string='Distance Travelled (km)',
        compute='_compute_distance_travelled',
        store=True,
        tracking=True
    )

    fuel_distance_travelled = fields.Float(
        string='Distance (same fuel)', copy=False,
        help='Distance used for this fill-up\'s efficiency. For a dual-fuel vehicle (e.g. Petrol + CNG) '
             'it is measured from the previous fill-up of the SAME fuel, not from the last odometer '
             'reading. For every other vehicle it equals the distance since the previous fill-up.')

    show_mileage = fields.Boolean(
        compute='_compute_show_mileage',
        store=True
    )

    mileage = fields.Float(
        string='Mileage (km/l)',
        compute='_compute_mileage',
        store=True,
        tracking=True,
        help='Vehicle mileage in kilometers per liter'
    )

    fill_type = fields.Selection([
        ('full', 'Full Tank'),
        ('partial', 'Partial Fill')
    ], string='Fill Type', required=True, default='full', tracking=True)

    fuel_type = fields.Selection([
        ('petrol', 'Petrol'),
        ('diesel', 'Diesel'),
        ('cng', 'CNG'),
        ('electric', 'Electric'),
        ('hybrid', 'Hybrid'),
        ('lpg', 'LPG'),
        ('def', 'DEF/AdBlue'),
        ('other', 'Other'),
    ], string='Fuel Type', required=True, tracking=True)

    station_type = fields.Selection([
        ('diesel_tanker', 'Diesel Tanker'),
        ('petrol_pump', 'Petrol Pump')
    ], string='Station Type', required=True, tracking=True)

    liters = fields.Float(
        string='Quantity',
        tracking=True,
        required=True,
        help='Fuel quantity in liters'
    )

    # Update to Monetary field
    price_per_liter = fields.Monetary(
        string='Price per Liter',
        tracking=True,
        required=True,
        currency_field='currency_id'
    )

    # Update to Monetary field
    total_amount = fields.Monetary(
        string='Total Amount',
        compute='_compute_total_amount',
        store=True,
        currency_field='currency_id'
    )

    odometer = fields.Float(
        string='Odometer Reading',
        tracking=True,
        required=True
    )

    notes = fields.Text(string='Notes', tracking=True)

    # New display fields for showing values with units
    liters_display = fields.Char(
        string='Quantity',
        compute='_compute_display_fields',
        store=True
    )

    odometer_display = fields.Char(
        string='Odometer Reading',
        compute='_compute_display_fields',
        store=True
    )

    previous_odometer_display = fields.Char(
        string='Previous Odometer',
        compute='_compute_display_fields',
        store=True
    )

    distance_travelled_display = fields.Char(
        string='Distance Travelled',
        compute='_compute_display_fields',
        store=True
    )

    mileage_display = fields.Char(
        string='Mileage',
        compute='_compute_display_fields',
        store=True
    )

    driver_id = fields.Many2one(
        'hr.employee',
        string='Driver',
        tracking=True,
        domain=[('job_title', 'ilike', 'driver')],
        help='Assigned driver for this vehicle'
    )
    vehicle_driver_id = fields.Many2one(
        'hr.employee',
        string='Driver',
        tracking=True,
        help='The employee who was driving the vehicle at this fill-up (the person who '
             'performed the fill-up is "Filled By"). Chosen from the list of employees; '
             'new fill-ups start with the vehicle\'s assigned driver.'
    )

    # ===== NEW FIELDS FOR ODOMETER REPLACEMENT/REVERSAL =====
    is_odometer_replaced = fields.Boolean(
        string='Odometer Replaced/Reversed',
        default=False,
        tracking=True,
        help='Check this if the odometer has been replaced or reversed'
    )

    odometer_replacement_reason = fields.Selection([
        ('replaced', 'Meter Replaced'),
        ('reversed', 'Meter Reversed/Damaged'),
        ('other', 'Other')
    ], string='Replacement Reason', tracking=True)

    odometer_replacement_notes = fields.Text(
        string='Replacement Notes',
        tracking=True,
        help='Additional notes about the odometer replacement/reversal'
    )

    show_odometer_replacement_warning = fields.Boolean(
        string='Show Replacement Warning',
        compute='_compute_show_odometer_replacement_warning',
        help='Shows warning when odometer reading is significantly lower than previous'
    )
    # ===== END NEW FIELDS =====

    # === METHODS TO DISABLE LOG NOTE FUNCTIONALITY ===

    def _track_subtype(self, init_values):
        """Override to disable automatic message posting"""
        return False

    def _message_get_suggested_recipients(self):
        """Override to control suggested recipients"""
        recipients = super()._message_get_suggested_recipients()
        return recipients

    @api.model
    def message_post(self, **kwargs):
        """Override message_post to block manual log notes"""
        # Block manual log notes (those without mail_post_autofollow context)
        if not self.env.context.get('mail_post_autofollow') and not self.env.context.get('mail_create_nolog'):
            # Check if this is a system message (automatic)
            message_type = kwargs.get('message_type', 'notification')
            subtype_xmlid = kwargs.get('subtype_xmlid', '')

            # Allow only system messages and notifications
            if message_type == 'comment' and not subtype_xmlid:
                # This is likely a manual log note, block it
                return self.env['mail.message']

        return super().message_post(**kwargs)

    def _message_post_after_hook(self, message, msg_vals):
        """Override to prevent certain message types"""
        # Only call super for system messages
        if msg_vals.get('message_type') != 'comment':
            return super()._message_post_after_hook(message, msg_vals)
        return message

    def _notify_thread(self, message, msg_vals=False, **kwargs):
        """Override to control notifications"""
        # Only notify for system messages, not manual log notes
        if msg_vals and msg_vals.get('message_type') == 'comment':
            return
        return super()._notify_thread(message, msg_vals, **kwargs)

    @api.model
    def _message_compute_author(self, author_id=None, email_from=None, raise_on_email=True):
        """Override to control message authoring - Fixed for Odoo 17"""
        return super()._message_compute_author(author_id, email_from, raise_on_email=raise_on_email)

    def _message_add_suggested_recipient(self, result, partner=None, email=None, lang=None, reason=''):
        """Override to control suggested recipients"""
        # Disable suggested recipients for manual messages
        if not self.env.context.get('mail_post_autofollow'):
            return result
        return super()._message_add_suggested_recipient(result, partner, email, lang, reason)

    # === END DISABLE LOG NOTE FUNCTIONALITY ===

    # Handle data migration during module upgrade
    @api.model
    def _init_column(self, column_name):
        """ Initialize datetime field based on existing date field during installation """
        result = super()._init_column(column_name)

        if column_name == 'datetime':
            # Only execute if we're initializing the datetime column
            query = """
                UPDATE simply_fleet_fuel_log 
                SET datetime = date + interval '12 hours'
                WHERE datetime IS NULL AND date IS NOT NULL
            """
            self.env.cr.execute(query)

        return result

    # ===== NEW METHOD: Check if odometer replacement warning should be shown =====
    @api.depends('odometer', 'previous_odometer', 'is_odometer_replaced')
    def _compute_show_odometer_replacement_warning(self):
        """Show warning when odometer reading goes backwards by more than 25000 km"""
        for record in self:
            if record.is_odometer_replaced:
                # If already marked as replaced, don't show warning
                record.show_odometer_replacement_warning = False
            elif record.previous_odometer and record.odometer:
                # Show warning if odometer decreased by more than 25000 km
                difference = record.previous_odometer - record.odometer
                record.show_odometer_replacement_warning = difference > 25000
            else:
                record.show_odometer_replacement_warning = False
    # ===== END NEW METHOD =====

    # NEW METHOD: per-fuel efficiency for dual-fuel vehicles
    @api.model
    def _is_per_fuel_vehicle(self, vehicle):
        """Efficiency is tracked per fuel only for dual-fuel vehicles with a second fuel."""
        return bool(vehicle and vehicle.dual_fuel and vehicle.fuel_type_secondary)

    @api.model
    def _dual_fuel_mileage_map(self, vehicle, logs):
        """Return {log_id: mileage} for a dual-fuel vehicle.

        `logs` must be the vehicle's logs (odometer > 0) ordered by datetime, id.
        Single source of truth used by both _compute_mileage and
        _update_chronological_chain so the two paths cannot disagree.

        A full fill-up of fuel X = (odometer - odometer of the previous full fill-up
        of X) / (its litres + litres of the partial fill-ups of X in between).
        Fill-ups of the other fuel are ignored; no previous full fill-up of X => 0.
        A replaced odometer or a 'missed previous fill-up' gives 0 and resets the
        reference (the odometer scale / history is unknown).  Fuels other than the
        vehicle's own two (e.g. DEF) are not fuel for efficiency and get 0.
        """
        fuels = {vehicle.fuel_type, vehicle.fuel_type_secondary}
        ref_odo = {}      # fuel -> odometer of its previous full fill-up
        pending = {}      # fuel -> litres of partial fill-ups since that reference
        last_any = {}     # fuel -> odometer of its previous fill-up (any type)
        result = {}
        for log in logs:
            result[log.id] = 0.0
            fuel = log.fuel_type
            if fuel not in fuels:
                continue
            if log.is_odometer_replaced:
                # New odometer baseline for every fuel
                ref_odo.clear()
                pending.clear()
                last_any.clear()
                last_any[fuel] = log.odometer
                if log.fill_type == 'full':
                    ref_odo[fuel] = log.odometer
                continue
            if log.fill_type != 'full':
                # Petrol only: a partial fill-up still gets an average, measured from
                # the previous petrol fill-up (partial or full).
                if (fuel == 'petrol' and not log.missed_previous_fillup
                        and fuel in last_any and (log.liters or 0.0) > 0):
                    distance = log.odometer - last_any[fuel]
                    if distance > 0:
                        result[log.id] = distance / log.liters
                last_any[fuel] = log.odometer
                pending[fuel] = pending.get(fuel, 0.0) + (log.liters or 0.0)
                continue
            last_any[fuel] = log.odometer
            if not log.missed_previous_fillup and fuel in ref_odo:
                litres = (log.liters or 0.0) + pending.get(fuel, 0.0)
                distance = log.odometer - ref_odo[fuel]
                if litres > 0 and distance > 0:
                    result[log.id] = distance / litres
            ref_odo[fuel] = log.odometer
            pending[fuel] = 0.0
        return result

    @api.model
    def _dual_fuel_distance_map(self, vehicle, logs):
        """Return {log_id: distance} for a dual-fuel vehicle: the distance each fill-up
        is measured over, in step with _dual_fuel_mileage_map.

        A full fill-up of fuel X is measured from the previous full fill-up of X (that is
        the numerator of its efficiency); a partial fill-up from the previous fill-up of X.
        No earlier fill-up of X, a replaced odometer or a missed fill-up => 0."""
        fuels = {vehicle.fuel_type, vehicle.fuel_type_secondary}
        ref_full = {}   # fuel -> odometer of its previous full fill-up
        last_any = {}   # fuel -> odometer of its previous fill-up (any type)
        result = {}
        for log in logs:
            result[log.id] = 0.0
            fuel = log.fuel_type
            if fuel not in fuels:
                continue
            if log.is_odometer_replaced:
                ref_full.clear()
                last_any.clear()
            elif not log.missed_previous_fillup:
                if log.fill_type == 'full' and fuel in ref_full:
                    result[log.id] = max(0.0, log.odometer - ref_full[fuel])
                elif log.fill_type != 'full' and fuel in last_any:
                    result[log.id] = max(0.0, log.odometer - last_any[fuel])
            last_any[fuel] = log.odometer
            if log.fill_type == 'full':
                ref_full[fuel] = log.odometer
        return result

    # NEW METHOD: Update chronological chain of fuel logs
    def _update_chronological_chain(self, vehicle_id):
        """Update previous_odometer for all fuel logs of a vehicle in chronological order"""
        if not vehicle_id:
            return

        # Prevent recursion by checking if we're already updating this vehicle
        if hasattr(self.env, '_chain_update_in_progress'):
            if vehicle_id in self.env._chain_update_in_progress:
                return
        else:
            self.env._chain_update_in_progress = set()

        # Mark this vehicle as being updated
        self.env._chain_update_in_progress.add(vehicle_id)

        try:
            # Get all fuel logs for this vehicle ordered by datetime
            fuel_logs = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', vehicle_id),
                ('odometer', '>', 0)
            ], order='datetime asc, id asc')

            if not fuel_logs:
                return

            # Get vehicle's initial odometer
            vehicle = self.env['simply.fleet.vehicle'].browse(vehicle_id)
            initial_odometer = vehicle.initial_odometer if vehicle.initial_odometer else 0.0

            previous_reading = initial_odometer
            # Single-fuel vehicles: fuel and distance of the partial fill-ups since the last full
            # tank. A full tank's efficiency covers everything since the previous full tank
            # (same rule as _compute_mileage), not just the distance since the previous entry.
            pending_fuel = 0.0
            pending_distance = 0.0

            # Dual-fuel vehicles: efficiency is per fuel (shared helper with the ORM compute)
            per_fuel = self._is_per_fuel_vehicle(vehicle)
            fuel_mileage = self._dual_fuel_mileage_map(vehicle, fuel_logs) if per_fuel else {}
            fuel_distance_map = self._dual_fuel_distance_map(vehicle, fuel_logs) if per_fuel else {}

            # Update each log in chronological order using direct SQL to avoid recursion
            for log in fuel_logs:
                # ===== MODIFIED: Handle odometer replacement/reversal =====
                if log.is_odometer_replaced:
                    # If odometer was replaced/reversed, use 0 as previous reading
                    # This resets the chain for this entry
                    distance_travelled = 0.0
                    mileage = 0.0
                    pending_fuel = pending_distance = 0.0

                    # Update the record
                    self.env.cr.execute("""
                        UPDATE simply_fleet_fuel_log 
                        SET previous_odometer = %s,
                            distance_travelled = %s,
                            fuel_distance_travelled = %s,
                            mileage = %s
                        WHERE id = %s
                    """, (0.0, distance_travelled, 0.0, mileage, log.id))

                    # Set current odometer as the new baseline for next entries
                    previous_reading = log.odometer
                else:
                    # Normal processing - calculate distance travelled
                    # No baseline (first fill-up, no initial odometer) => no distance
                    distance_travelled = max(0, log.odometer - previous_reading) if (log.odometer > 0 and previous_reading) else 0.0

                    # Calculate mileage if this is a full tank fill
                    mileage = 0.0
                    if per_fuel:
                        mileage = fuel_mileage.get(log.id, 0.0)
                    else:
                        liters = log.liters or 0.0
                        if log.fill_type == 'full':
                            total_fuel = liters + pending_fuel
                            total_distance = distance_travelled + pending_distance
                            if not log.missed_previous_fillup and total_fuel > 0 and total_distance > 0:
                                mileage = total_distance / total_fuel
                            pending_fuel = pending_distance = 0.0
                        else:
                            # Partial fill-up: petrol still gets an average of its own;
                            # every partial adds to the next full tank's figures.
                            if (log.fuel_type == 'petrol' and not log.missed_previous_fillup
                                    and liters > 0 and distance_travelled > 0):
                                mileage = distance_travelled / liters
                            pending_fuel += liters
                            pending_distance += distance_travelled

                    # Update all fields at once with direct SQL
                    fuel_distance = fuel_distance_map.get(log.id, 0.0) if per_fuel else distance_travelled
                    self.env.cr.execute("""
                        UPDATE simply_fleet_fuel_log 
                        SET previous_odometer = %s,
                            distance_travelled = %s,
                            fuel_distance_travelled = %s,
                            mileage = %s
                        WHERE id = %s
                    """, (previous_reading, distance_travelled, fuel_distance, mileage, log.id))

                    # Set the previous reading for the next log
                    previous_reading = log.odometer
                # ===== END MODIFICATION =====

            # Invalidate cache for the updated fields
            fuel_logs.invalidate_recordset(['previous_odometer', 'distance_travelled', 'fuel_distance_travelled', 'mileage'])

            # Force recomputation of display fields only (these don't trigger writes)
            for log in fuel_logs:
                log._compute_display_fields()

        finally:
            # Remove this vehicle from the update set
            self.env._chain_update_in_progress.discard(vehicle_id)

    # Compute date from datetime for compatibility
    @api.depends('datetime')
    def _compute_date(self):
        for record in self:
            if record.datetime:
                record.date = record.datetime.date()
            else:
                record.date = False

    @api.depends('datetime')
    def _compute_time_display(self):
        for record in self:
            if record.datetime:
                # Format the time as HH:MM:SS (fixed: removed extra colon)
                record.time_display = record.datetime.strftime('%H:%M:%S')
            else:
                record.time_display = False  # Fixed spelling of False

    # Compute method for display fields with units
    @api.depends('liters', 'odometer', 'previous_odometer', 'distance_travelled', 'mileage', 'fuel_type')
    def _compute_display_fields(self):
        for record in self:
            # CNG is measured by weight (kg); every other fuel by volume (L)
            qty_unit = 'kg' if record.fuel_type == 'cng' else 'L'
            # Format with units (handle zero and None values)
            record.liters_display = f"{record.liters} {qty_unit}" if record.liters else f"0 {qty_unit}"
            record.odometer_display = f"{int(record.odometer)} km" if record.odometer else "0 km"
            record.previous_odometer_display = f"{int(record.previous_odometer)} km" if record.previous_odometer else "0 km"
            record.distance_travelled_display = f"{int(record.distance_travelled)} km" if record.distance_travelled else "0 km"

            # Only show mileage for full tank fills
            if record.mileage and (record.fill_type == 'full' or record.fuel_type == 'petrol'):
                record.mileage_display = f"{round(record.mileage, 2)} km/{qty_unit}"
            else:
                record.mileage_display = f"0 km/{qty_unit}"

    @api.depends('vehicle_id', 'vehicle_id.fuel_type_secondary')
    def _compute_is_dual_fuel_vehicle(self):
        for record in self:
            record.is_dual_fuel_vehicle = bool(record.vehicle_id and record.vehicle_id.fuel_type_secondary)

    # New compute method for vehicle type code
    @api.depends('vehicle_id', 'vehicle_id.vehicle_type_id', 'vehicle_id.vehicle_type_id.code')
    def _compute_vehicle_type_code(self):
        for record in self:
            if record.vehicle_id and record.vehicle_id.vehicle_type_id and record.vehicle_id.vehicle_type_id.code:
                record.vehicle_type_code = record.vehicle_id.vehicle_type_id.code
            else:
                record.vehicle_type_code = 'car'  # Default to car if no type code found

    @api.depends('datetime')
    def _compute_display_date(self):
        for record in self:
            if record.datetime:
                # Get the user's timezone
                user_tz = self.env.user.tz or 'UTC'
                try:
                    # Convert to user's timezone for display purposes
                    dt_as_utc = pytz.UTC.localize(record.datetime.replace(tzinfo=None)) if not record.datetime.tzinfo else record.datetime
                    local_dt = dt_as_utc.astimezone(pytz.timezone(user_tz))

                    # Set both date and time using the timezone-converted datetime
                    # This ensures the date is correct in the user's timezone
                    record.display_date = local_dt.date()
                    record.datetime_display = local_dt.strftime('%I:%M %p')
                except Exception as e:
                    _logger.error(f"Timezone conversion error: {e}")
                    # Fallback to UTC if conversion fails
                    record.display_date = record.datetime.date()
                    record.datetime_display = record.datetime.strftime('%I:%M %p')
            else:
                record.display_date = False
                record.datetime_display = False

    @api.depends('fill_type', 'fuel_type')
    def _compute_show_mileage(self):
        for record in self:
            record.show_mileage = bool(record.fill_type == 'full' or record.fuel_type == 'petrol')

    @api.onchange('fill_type')
    def _onchange_fill_type(self):
        for record in self:
            if record.fill_type == 'partial' and record.fuel_type != 'petrol':
                record.mileage = False

    @api.depends('station_type')
    def _compute_show_transaction_type(self):
        for record in self:
            record.show_transaction_type = True

    @api.onchange('station_type')
    def _onchange_station_type(self):
        """Auto-assign fuel type based on station type, unless vehicle is dual-fuel
        (in which case the user manually selects the fuel being filled).
        - Diesel Tanker → Diesel
        - Petrol Pump   → Petrol
        """
        if self.is_dual_fuel_vehicle:
            return
        station_to_fuel = {
            'diesel_tanker': 'diesel',
            'petrol_pump': 'petrol',
        }
        if self.station_type in station_to_fuel:
            self.fuel_type = station_to_fuel[self.station_type]

    # ===== MODIFIED: Updated mileage computation to include partial fills =====
    @api.depends('distance_travelled', 'liters', 'fill_type', 'vehicle_id', 'datetime', 'missed_previous_fillup',
                 'fuel_type', 'odometer', 'is_odometer_replaced',
                 'vehicle_id.dual_fuel', 'vehicle_id.fuel_type', 'vehicle_id.fuel_type_secondary')
    def _compute_mileage(self):
        dual_maps = {}  # vehicle id -> {log id: mileage}, one search per vehicle
        for record in self:
            if record.id and self._is_per_fuel_vehicle(record.vehicle_id):
                vid = record.vehicle_id.id
                if vid not in dual_maps:
                    vlogs = self.env['simply.fleet.fuel.log'].search([
                        ('vehicle_id', '=', vid), ('odometer', '>', 0),
                    ], order='datetime asc, id asc')
                    dual_maps[vid] = self._dual_fuel_mileage_map(record.vehicle_id, vlogs)
                record.mileage = dual_maps[vid].get(record.id, 0.0)
                continue
            # A fill-up flagged "Missed previous fill-up" has an unknown distance/fuel
            # history, so no efficiency is reported for it.
            if record.missed_previous_fillup:
                record.mileage = 0.0
            elif record.fill_type != 'full' and record.fuel_type == 'petrol':
                # Petrol partial fill-up: distance since the previous fill-up / litres
                record.mileage = (record.distance_travelled / record.liters
                                  if record.liters and record.liters > 0 and record.distance_travelled else 0.0)
            elif record.fill_type == 'full' and record.liters and record.liters > 0:
                # For full tank, accumulate fuel and distance from previous partial fills
                total_fuel = record.liters
                total_distance = record.distance_travelled or 0.0

                if record.vehicle_id and record.datetime:
                    # Find all partial fills since the last full tank
                    # Search for logs between the previous full tank and this one
                    previous_full_tank = self.env['simply.fleet.fuel.log'].search([
                        ('vehicle_id', '=', record.vehicle_id.id),
                        ('datetime', '<', record.datetime),
                        ('fill_type', '=', 'full'),
                        ('id', '!=', record._origin.id or False),
                    ], order='datetime desc, id desc', limit=1)

                    # Define the search domain for partial fills
                    domain = [
                        ('vehicle_id', '=', record.vehicle_id.id),
                        ('datetime', '<', record.datetime),
                        ('fill_type', '=', 'partial'),
                        ('id', '!=', record._origin.id or False),
                    ]

                    # If there was a previous full tank, only get partials after it
                    if previous_full_tank:
                        domain.append(('datetime', '>', previous_full_tank.datetime))

                    # Get all partial fills in this range
                    partial_fills = self.env['simply.fleet.fuel.log'].search(
                        domain,
                        order='datetime asc, id asc'
                    )

                    # Accumulate fuel and distance from partial fills
                    for partial in partial_fills:
                        if partial.liters:
                            total_fuel += partial.liters
                        if partial.distance_travelled:
                            total_distance += partial.distance_travelled

                # Calculate mileage with accumulated values
                if total_fuel > 0 and total_distance > 0:
                    record.mileage = total_distance / total_fuel
                else:
                    record.mileage = 0.0
            else:
                record.mileage = 0.0
    # ===== END MODIFIED MILEAGE COMPUTATION =====

    @api.depends('liters', 'price_per_liter')
    def _compute_total_amount(self):
        for record in self:
            record.total_amount = (record.liters or 0.0) * (record.price_per_liter or 0.0)

    @api.depends('vehicle_id', 'datetime', 'is_odometer_replaced')
    def _compute_previous_odometer(self):
        for record in self:
            if not record.vehicle_id or not record.vehicle_id.exists():
                record.previous_odometer = 0.0
                continue

            # ===== MODIFIED: Handle odometer replacement =====
            if record.is_odometer_replaced:
                # If odometer is replaced, set previous to 0
                record.previous_odometer = 0.0
                continue
            # ===== END MODIFICATION =====

            try:
                # Find the most recent fuel log for this vehicle with a valid odometer reading
                previous_log = self.env['simply.fleet.fuel.log'].search([
                    ('vehicle_id', '=', record.vehicle_id.id),
                    ('datetime', '<', record.datetime or fields.Datetime.now()),  # Use datetime instead of date
                    ('id', '!=', record._origin.id or False),
                    ('odometer', '>', 0)  # Only consider logs with positive odometer values
                ], order='datetime desc, id desc', limit=1)

                if previous_log and previous_log.exists():
                    record.previous_odometer = previous_log.odometer
                else:
                    # If no previous log exists, use the vehicle's initial odometer or 0
                    record.previous_odometer = record.vehicle_id.initial_odometer if record.vehicle_id.initial_odometer else 0.0
            except Exception as e:
                _logger.error(f"Error computing previous odometer: {e}")
                record.previous_odometer = 0.0

    @api.depends('odometer', 'previous_odometer', 'is_odometer_replaced')
    def _compute_distance_travelled(self):
        for record in self:
            # ===== MODIFIED: Handle odometer replacement =====
            if record.is_odometer_replaced:
                # If odometer is replaced, distance is 0
                record.distance_travelled = 0.0
            elif record.odometer and record.odometer > 0 and record.previous_odometer:
                # previous_odometer is 0 only for a vehicle's first fill-up (no earlier
                # log, no initial odometer): no distance is reported, like the original app.
                # Calculate the distance traveled (always non-negative)
                distance = record.odometer - record.previous_odometer
                record.distance_travelled = max(0, distance)  # Ensure non-negative
            else:
                record.distance_travelled = 0.0
            # ===== END MODIFICATION =====

    @api.onchange('vehicle_id', 'datetime')
    def _onchange_vehicle_id(self):
        if not self.vehicle_id or not self.vehicle_id.exists():
            return

        # Update the code to use datetime instead of date
        if self.datetime:
            previous_log = self.env['simply.fleet.fuel.log'].search([
                ('vehicle_id', '=', self.vehicle_id.id),
                ('datetime', '<', self.datetime),
                ('odometer', '>', 0)
            ], order='datetime desc, id desc', limit=1)

            if previous_log and previous_log.exists():
                self.previous_odometer = previous_log.odometer
            else:
                self.previous_odometer = self.vehicle_id.initial_odometer if self.vehicle_id.initial_odometer else 0.0

        if not self.fill_type:
            self.fill_type = 'full'

        # Auto-fill fuel type from vehicle whenever vehicle changes.
        # For dual-fuel vehicles, default to primary fuel — user can switch to secondary.
        if self.vehicle_id.fuel_type:
            self.fuel_type = self.vehicle_id.fuel_type

    # ===== NEW ONCHANGE: Handle odometer replacement checkbox =====
    @api.onchange('is_odometer_replaced')
    def _onchange_is_odometer_replaced(self):
        """When odometer replacement is checked, clear the replacement reason"""
        if not self.is_odometer_replaced:
            self.odometer_replacement_reason = False
            self.odometer_replacement_notes = False
    # ===== END NEW ONCHANGE =====

    # ===== MODIFIED: Enhanced odometer validation with replacement handling =====
    @api.constrains('odometer', 'previous_odometer', 'is_odometer_replaced', 'odometer_replacement_reason')
    def _check_odometer(self):
        for record in self:
            # Check that odometer is provided
            if not record.odometer or record.odometer <= 0:
                raise UserError(_('New odometer reading is required and must be greater than zero'))

            # Skip backward odometer validation if odometer is marked as replaced
            if record.is_odometer_replaced:
                # Ensure replacement reason is provided when marked as replaced
                if not record.odometer_replacement_reason:
                    raise UserError(_(
                        'Please select a reason for the odometer replacement/reversal.'
                    ))
                # Skip all other validations for replaced odometers
                continue

            # Check if odometer went backwards by more than 25000 km
            if record.previous_odometer and record.odometer < record.previous_odometer:
                difference = record.previous_odometer - record.odometer
                
                if difference > 25000:
                    # Show detailed error message with option to mark as replaced
                    raise ValidationError(_(
                        'The new odometer reading (%s km) is %s km less than the previous reading (%s km).\n\n'
                        'If the odometer has been replaced, reversed, or damaged:\n'
                        '1. Check the "Odometer Replaced/Reversed" checkbox\n'
                        '2. Select the appropriate reason\n'
                        '3. Add any relevant notes\n\n'
                        'Otherwise, please verify your odometer reading.'
                    ) % (int(record.odometer), int(difference), int(record.previous_odometer)))
                else:
                    # Normal backward validation for smaller differences
                    raise UserError(_(
                        'New odometer reading (%s km) cannot be less than the previous reading (%s km). '
                        'Please check your odometer reading and ensure it\'s correct.'
                    ) % (int(record.odometer), int(record.previous_odometer)))

            # Cross-check against Service records up to this fill's date — the
            # odometer shouldn't go backwards relative to any module tracking
            # it, not just this vehicle's other fuel logs. Mirrors the
            # equivalent fuel-log check already done in vehicle_service.py's
            # own _check_odometer, in the other direction.
            last_service = self.env['simply.fleet.vehicle.service'].search([
                ('vehicle_id', '=', record.vehicle_id.id),
                ('state', '!=', 'cancelled'),
                ('service_date', '<=', record.date or fields.Date.today()),
            ], limit=1, order='service_date desc, id desc')
            if last_service and record.odometer < last_service.odometer_at_service:
                service_dt = last_service.service_date.strftime('%b %d, %Y') if last_service.service_date else ''
                if last_service.service_time:
                    service_dt = '%s, %s' % (service_dt, last_service.service_time)
                raise ValidationError(_(
                    'You cannot enter %s. A record with %s exists on %s in Fill-ups.'
                ) % (int(record.odometer), '%.2f' % last_service.odometer_at_service, service_dt))

            # Optional: Warning for unusually large odometer jumps (more than 2000 km)
            if record.previous_odometer and record.odometer > record.previous_odometer + 2000:
                # This could be a warning instead of an error, depending on your business needs
                pass  # You can implement a warning mechanism here if needed

            # Check if previous odometer is zero (except for first entry)
            if record.previous_odometer == 0:
                # Check if this is really the first log for this vehicle
                previous_logs_count = self.env['simply.fleet.fuel.log'].search_count([
                    ('vehicle_id', '=', record.vehicle_id.id),
                    ('id', '!=', record._origin.id or False),
                ])

                if previous_logs_count > 0:
                    raise UserError(_('Previous odometer cannot be zero except for the first fuel log entry'))
    # ===== END MODIFIED VALIDATION =====

    @api.constrains('liters')
    def _check_fuel_amount(self):
        for record in self:
            if not record.liters:
                raise UserError(_('Quantity is required. Please enter a value.'))
            elif record.liters <= 0:
                raise UserError(_('Quantity must be greater than zero'))

    @api.model_create_multi
    def create(self, vals_list):
        station_to_fuel = {
            'diesel_tanker': 'diesel',
            'petrol_pump': 'petrol',
        }
        for vals in vals_list:
            # Ensure liters is provided in creation
            if 'liters' not in vals or not vals.get('liters'):
                raise UserError(_('Quantity (liters) is a required field.'))
            # "Filled By" is always the user creating the fill-up.
            if not vals.get('driver_id'):
                vals['driver_id'] = self.sf_current_employee()['id']
            # Every new fill-up records who was driving (system scripts/tests are exempt, and so are
            # the fill-ups the Diesel Tanker dispensing screen creates: it has no Driver field and uses
            # the vehicle's assigned driver when there is one).
            if (not self.env.su and not self.env.context.get('from_dispensing')
                    and not vals.get('vehicle_driver_id')):
                raise UserError(_('Please select the Driver for this fill-up.'))

            # Auto-assign fuel type from vehicle first (takes priority)
            if vals.get('vehicle_id'):
                vehicle = self.env['simply.fleet.vehicle'].browse(vals['vehicle_id'])
                if vehicle.fuel_type:
                    # Dual-fuel vehicles (e.g. Petrol + CNG) and DEF-enabled diesel
                    # vehicles choose the fuel per fill-up: keep the user's choice when
                    # it is one of the vehicle's own fuels, otherwise use the primary fuel.
                    per_fill_fuels = set()
                    if vehicle.dual_fuel and vehicle.fuel_type_secondary:
                        per_fill_fuels = {vehicle.fuel_type, vehicle.fuel_type_secondary}
                    elif vehicle.has_def and vehicle.fuel_type == 'diesel':
                        per_fill_fuels = {'diesel', 'def'}
                    if vals.get('fuel_type') not in per_fill_fuels:
                        vals['fuel_type'] = vehicle.fuel_type

            # Fall back to station type inference only if vehicle has no fuel type set
            if not vals.get('fuel_type') and vals.get('station_type'):
                vals['fuel_type'] = station_to_fuel.get(vals['station_type'], vals.get('fuel_type'))

            # Cost/unit is mandatory for every fill-up, whatever the fuel (system
            # scripts/tests are exempt) - except fuel taken from the company's own diesel
            # tanker, which has no pump price: there it is optional and stored as 0.
            if vals.get('station_type') == 'diesel_tanker':
                if not vals.get('price_per_liter'):
                    vals['price_per_liter'] = 0.0      # the column cannot be empty
            elif not self.env.su and not vals.get('price_per_liter'):
                raise UserError(_('Please enter the Cost/unit for this fill-up.'))

            if not vals.get('name'):
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.fuel.log')

        records = super(SimplyFleetFuelLog, self).create(vals_list)

        # Update chronological chain for each affected vehicle
        affected_vehicles = set()
        for record in records:
            if record.vehicle_id:
                affected_vehicles.add(record.vehicle_id.id)

        # Update chains for all affected vehicles. sudo reason: the chain rewrites the derived
        # figures (mileage, display text) of the new entry, which a normal user who just created
        # it may not "edit" (write() is for managers only).
        for vehicle_id in affected_vehicles:
            records.sudo()._update_chronological_chain(vehicle_id)

        return records

    # Computed / system fields that change by themselves: not a "change by a person".
    _SF_HISTORY_SKIP = {
        'previous_odometer', 'distance_travelled', 'mileage', 'created_by', 'date', 'name',
        'vehicle_root', 'fuel_distance_travelled',
    }

    @api.model
    def sf_entry_bundle(self, res_id, field_names):
        """Everything the fill-up screens need to open one entry, in a single server call:
        the record, its attachment names and its change history. (Three separate calls used to
        run one after another, and each one costs a network round trip, which is what made
        opening an entry feel slow on phones.)"""
        rec = self.browse(res_id).exists()
        if not rec:
            return {'rec': False, 'attachments': [], 'history': {'count': 0, 'entries': []}}
        vals = rec.read(field_names)[0]
        attachments = [{'id': a.id, 'name': a.name} for a in rec.attachment_ids]
        try:
            history = self.sf_change_history(res_id)
        except Exception:  # history is informational only
            history = {'count': 0, 'entries': []}
        return {'rec': vals, 'attachments': attachments, 'history': history}

    @api.model
    def sf_change_history(self, res_id):
        """Edits made to one fill-up after it was created: who, when (IST) and
        what changed (old -> new). Backs the "Change history" block under the
        attachments of a fill-up."""
        rec = self.browse(res_id).exists()
        if not rec:
            return {'count': 0, 'entries': []}
        rec.check_access_rights('read')
        rec.check_access_rule('read')
        ist = pytz.timezone('Asia/Kolkata')

        def to_ist(dt):
            return pytz.UTC.localize(dt).astimezone(ist).strftime('%d %b %Y, %I:%M %p') if dt else ''

        # sudo reason: mail.tracking.value is readable by the system group only;
        # only the tracked changes of this one record (already readable above) are returned.
        messages = self.env['mail.message'].sudo().search([
            ('model', '=', self._name), ('res_id', '=', rec.id),
            ('tracking_value_ids', '!=', False),
            ('date', '>', rec.create_date + timedelta(seconds=30)),
        ], order='id asc')
        entries = []
        # Attachment added / removed notes (posted by _sf_log_event)
        for note in self.env['mail.message'].sudo().search([
            ('model', '=', self._name), ('res_id', '=', rec.id),
            ('subject', 'in', ['Attachment added', 'Attachment removed']),
            ('date', '>', rec.create_date + timedelta(seconds=30)),
        ], order='id asc'):
            entries.append({
                'who': note.author_id.name or note.create_uid.name or '-',
                'when': to_ist(note.date),
                '_sort': note.id,
                'changes': [{'label': note.subject, 'old': '', 'new': (note.body or '').replace('<p>', '').replace('</p>', ''),
                             'is_time': False}],
            })
        for msg in messages:
            changes = []
            for tv in msg.tracking_value_ids:
                fname = tv.field_id.name
                if fname in self._SF_HISTORY_SKIP:
                    continue
                ttype = tv.field_id.ttype

                def val(old):
                    if ttype in ('datetime',):
                        return to_ist(tv.old_value_datetime if old else tv.new_value_datetime)
                    if ttype == 'date':
                        d = tv.old_value_datetime if old else tv.new_value_datetime
                        return d.strftime('%d %b %Y') if d else ''
                    if ttype in ('float', 'monetary'):
                        v = tv.old_value_float if old else tv.new_value_float
                        return ('%.3f' % v).rstrip('0').rstrip('.')
                    if ttype == 'integer':
                        return str(tv.old_value_integer if old else tv.new_value_integer)
                    return (tv.old_value_char if old else tv.new_value_char) or ''

                changes.append({
                    'label': tv.field_id.field_description,
                    'old': val(True) or '-',
                    'new': val(False) or '-',
                    'is_time': ttype == 'datetime',
                })
            if changes:
                entries.append({
                    'who': msg.author_id.name or msg.create_uid.name or '-',
                    'when': to_ist(msg.date),
                    '_sort': msg.id,
                    'changes': changes,
                })
        entries.sort(key=lambda e: e['_sort'])
        for e in entries:
            e.pop('_sort', None)
        return {'count': len(entries), 'entries': entries[::-1]}

    @api.model
    def sf_link_attachment(self, res_id, attachment_id):
        """Show an uploaded file in a fill-up's Attachments field.

        Used by the background upload queue after it has stored a file. A plain
        write() cannot be used: normal (non-manager) users are not allowed to edit
        a saved fill-up, so their photos were stored but never linked and the
        entry showed no attachments. Here the link is made on their behalf, but
        only for a file they uploaded themselves to a fill-up they created
        (managers: any fill-up they can see)."""
        rec = self.browse(res_id).exists()
        att = self.env['ir.attachment'].browse(attachment_id).exists()
        if not rec or not att:
            raise UserError(_("The fill-up or the attachment no longer exists."))
        rec.check_access_rights('read')
        rec.check_access_rule('read')
        is_manager = self.env.user.has_group('simply_fleet.group_simply_fleet_manager')
        if att.res_model != self._name or att.res_id != rec.id:
            raise AccessError(_("This file does not belong to that fill-up."))
        if not is_manager and (att.create_uid != self.env.user or rec.create_uid != self.env.user):
            raise AccessError(_("You can only attach your own files to fill-ups you created."))
        # sudo reason: non-managers may not write saved fill-ups (see write()); the checks
        # above limit this to linking one file the caller uploaded to their own entry.
        rec.sudo().write({'attachment_ids': [(4, att.id)]})
        return True

    @api.model
    def sf_current_employee(self):
        """The signed-in user's employee record (created on first use), used
        as "Filled By" for the fill-ups they create."""
        user = self.env.user
        Employee = self.env['hr.employee'].sudo()
        emp = Employee.search([('user_id', '=', user.id)], limit=1)
        if not emp:
            emp = Employee.create({'name': user.name, 'user_id': user.id})
        return {'id': emp.id, 'name': emp.name, 'work_email': emp.work_email or False,
                'user_id': [user.id, user.name]}

    def _sf_log_event(self, label, text):
        """Add a line to this entry's history (a permanent note nobody can edit or delete)."""
        self.ensure_one()
        # sudo reason: the history note is written on behalf of whoever made the change, even a
        # user who may not post messages themselves; the author stays the signed-in user.
        self.sudo().message_post(
            body=text, subject=label, message_type='notification',
            subtype_xmlid='mail.mt_note', author_id=self.env.user.partner_id.id,
        )

    def _sf_history_text(self):
        """The entry's history as plain text (kept in the permanent record when it is deleted)."""
        self.ensure_one()
        try:
            data = self.sf_change_history(self.id)
        except Exception:
            return ''
        lines = []
        for e in data.get('entries', []):
            for c in e['changes']:
                lines.append('%s - %s: %s %s %s' % (e['when'], e['who'], c['label'], c['old'], c['new']) )
        return '\n'.join(lines)

    def _sf_is_admin(self):
        """Odoo Administrator (Settings access), or internal server code running as superuser."""
        return self.env.su or self.env.user.has_group('base.group_system')

    def _sf_can_delete(self):
        """Deleting entries and taking files off them. For now nobody may (see
        ALLOW_ADMIN_FUEL_LOG_DELETE in fuel_log_audit.py), not even an Administrator."""
        if self.env.context.get('module_uninstall'):
            return True
        return ALLOW_ADMIN_FUEL_LOG_DELETE and self._sf_is_admin()

    @api.model
    def _sf_attachment_commands_remove(self, commands, current_ids):
        """True when a many2many command list would take away any file that is linked now."""
        keep = set(current_ids)
        for cmd in commands or []:
            if not isinstance(cmd, (list, tuple)) or not cmd:
                continue
            code = cmd[0]
            if code in (2, 3) and cmd[1] in keep:
                keep.discard(cmd[1])
            elif code == 5:
                keep = set()
            elif code == 6:
                keep = keep & set(cmd[2] or [])
        return keep != set(current_ids)

    def write(self, vals):
        # Saved fill-ups can only be changed by Fleet Managers (and Administrators). The old
        # "fuel_log_creating" context switch is no longer honoured here: a context travels with
        # the request, so anybody could have switched it on. Internal code that must write on
        # behalf of someone uses sudo() instead (see sf_link_attachment, vehicle.write).
        if not self.env.su and not self.env.user.has_group('simply_fleet.group_simply_fleet_manager'):
            raise AccessError(_("You are not allowed to edit fuel log entries. Only Fleet Managers can modify saved records."))
        # Files attached to a fill-up can only be taken away by an Administrator.
        files_before = {}
        if 'attachment_ids' in vals:
            for rec in self:
                files_before[rec.id] = rec.attachment_ids
                if (self._sf_attachment_commands_remove(vals['attachment_ids'], rec.attachment_ids.ids)
                        and not self._sf_can_delete()):
                    raise AccessError(_("Attachments cannot be removed from a fuel log entry at the moment."))
        if not self.env.su and 'vehicle_driver_id' in vals and not vals['vehicle_driver_id']:
            raise UserError(_('The Driver of a fill-up cannot be left empty.'))

        # Prevent recursion during chain updates
        if hasattr(self.env, '_chain_update_in_progress'):
            # If we're updating within a chain update, just call super and return
            for record in self:
                if record.vehicle_id and record.vehicle_id.id in self.env._chain_update_in_progress:
                    return super().write(vals)

        # Store original vehicle_ids and datetimes before update
        original_data = {}
        affected_vehicles = set()

        for record in self:
            original_data[record.id] = {
                'vehicle_id': record.vehicle_id.id if record.vehicle_id else False,
                'datetime': record.datetime
            }
            if record.vehicle_id:
                affected_vehicles.add(record.vehicle_id.id)

        # Perform the update
        result = super().write(vals)

        # Record attachment changes in the entry's history (it cannot be deleted, see fuel_log_audit.py)
        if 'attachment_ids' in vals:
            for rec in self:
                before = files_before.get(rec.id, rec.attachment_ids.browse())
                added = rec.attachment_ids - before
                removed = before - rec.attachment_ids
                if added:
                    rec._sf_log_event('Attachment added', ', '.join(added.mapped('name')))
                if removed:
                    rec._sf_log_event('Attachment removed', ', '.join(removed.mapped('name')))

        # Check if vehicle_id or datetime changed
        for record in self:
            # Add new vehicle to affected list if vehicle changed
            if 'vehicle_id' in vals and record.vehicle_id:
                affected_vehicles.add(record.vehicle_id.id)

        # Update chronological chain for all affected vehicles
        for vehicle_id in affected_vehicles:
            self._update_chronological_chain(vehicle_id)

        return result

    def unlink(self):
        # For now nobody can delete a fuel log entry, not even an Administrator.
        if self and not self._sf_can_delete():
            raise AccessError(_("Fuel log entries cannot be deleted at the moment."))
        # Keep a permanent record of what was deleted, by whom and when.
        for rec in self:
            self.env['simply.fleet.fuel.log.audit'].sudo().create({
                'event': 'entry_deleted',
                'res_id': rec.id,
                'vehicle_name': rec.vehicle_id.name or '',
                'entry_datetime': rec.datetime,
                'detail': _("Entry deleted. Odometer %(odo)s, quantity %(qty)s, total %(tot)s, driver %(drv)s. Files: %(files)s",
                            odo=rec.odometer, qty=rec.liters, tot=rec.total_amount,
                            drv=rec.vehicle_driver_id.name or '-',
                            files=', '.join(rec.attachment_ids.mapped('name')) or '-'),
                'history_snapshot': rec._sf_history_text(),
            })
        # Store vehicle_ids before deletion
        affected_vehicles = set()
        for record in self:
            if record.vehicle_id:
                affected_vehicles.add(record.vehicle_id.id)

        # Perform deletion (the entry's own history goes with it; the record above keeps it)
        result = super(SimplyFleetFuelLog, self.with_context(sf_fuel_log_cascade=True)).unlink()

        # Update chronological chain for affected vehicles
        for vehicle_id in affected_vehicles:
            self._update_chronological_chain(vehicle_id)

        return result

    @api.model
    def _sf_backfill_fuel_distance(self):
        """One-off: fill the same-fuel distance of fill-ups saved before it existed.
        Re-runs the chain of every vehicle that has fill-ups; guarded so it runs once."""
        param = self.env['ir.config_parameter'].sudo()
        if param.get_param('simply_fleet.fuel_distance_backfilled'):
            return True
        groups = self.env['simply.fleet.fuel.log'].sudo()._read_group(
            [('odometer', '>', 0)], ['vehicle_id'], ['__count'])
        vehicle_ids = [vehicle.id for vehicle, _count in groups if vehicle]
        for vid in vehicle_ids:
            self.env['simply.fleet.fuel.log'].sudo()._update_chronological_chain(vid)
        param.set_param('simply_fleet.fuel_distance_backfilled', '1')
        return True


    # ── Fill-ups screen: one page at a time ──────────────────────────────
    # The Fill-ups screen used to download every fill-up (4+ MB on production)
    # and filter/page them in the browser. It now asks for one page plus the
    # record count and the summary totals for the current filters, in a
    # single round trip.
    _SF_FILLUP_FIELDS = [
        'id', 'vehicle_id', 'datetime', 'odometer', 'distance_travelled', 'fuel_distance_travelled',
        'liters', 'total_amount', 'mileage', 'fill_type', 'missed_previous_fillup',
        'fuel_type', 'driver_id', 'vehicle_driver_id', 'currency_id',
        'transaction_type_id', 'card_number', 'fuel_brand', 'filling_station', 'notes',
    ]
    _SF_FILLUP_ORDERS = ('datetime desc, id desc', 'datetime asc, id asc')

    @api.model
    def sf_fillup_page(self, domain=None, limit=10, offset=0, order=None):
        """Return {'records', 'total', 'stats'} for the Fill-ups screen.

        records: one page of fill-ups matching ``domain`` (fields as listed in
                 _SF_FILLUP_FIELDS), newest first unless ``order`` asks for oldest.
        total:   how many fill-ups match ``domain`` (for the pager).
        stats:   cost / quantity / efficiency inputs over ALL matching fill-ups.
        Record rules and access rights apply exactly as for a normal search.
        """
        domain = domain or []
        limit = max(1, min(int(limit or 10), 500))
        offset = max(0, int(offset or 0))
        if order not in self._SF_FILLUP_ORDERS:
            order = self._SF_FILLUP_ORDERS[0]
        total = self.search_count(domain)
        records = self.search_read(domain, self._SF_FILLUP_FIELDS, limit=limit, offset=offset, order=order)
        return {
            'records': records,
            'total': total,
            'stats': self._sf_fillup_stats(domain, order),
        }

    @api.model
    def _sf_fillup_stats(self, domain, order):
        """Totals the screen's summary bar shows, computed in SQL.

        cost:  sum of the amounts of every matching fill-up.
        units: per unit (CNG in Kg, everything else in Ltr) -
               qty     = total quantity,
               dist    = distance of the rows that show an efficiency,
               eff_qty = the quantity behind that efficiency (distance / mileage);
               average efficiency = dist / eff_qty.
        A row shows an efficiency when it is a full fill-up or petrol, and has a mileage.
        """
        self.check_access_rights('read')
        query = self._where_calc(domain)
        self._apply_ir_rules(query, 'read')
        from_clause, where_clause, where_params = query.get_sql()
        t = '"%s"' % self._table
        shows_eff = (
            "(COALESCE({t}.fill_type, '') = 'full' OR COALESCE({t}.fuel_type, '') = 'petrol')"
            " AND COALESCE({t}.mileage, 0) <> 0"
        ).format(t=t)
        self.env.cr.execute("""
            SELECT COALESCE({t}.fuel_type, '') = 'cng' AS is_cng,
                   COALESCE(SUM({t}.total_amount), 0),
                   COALESCE(SUM({t}.liters), 0),
                   COALESCE(SUM({t}.fuel_distance_travelled) FILTER (WHERE {eff}), 0),
                   COALESCE(SUM({t}.fuel_distance_travelled / NULLIF({t}.mileage, 0)) FILTER (WHERE {eff}), 0)
              FROM {from_clause}
             WHERE {where}
          GROUP BY 1
        """.format(t=t, eff=shows_eff, from_clause=from_clause, where=where_clause or 'TRUE'), where_params)
        cost = 0.0
        units = []
        for is_cng, amount, qty, dist, eff_qty in self.env.cr.fetchall():
            cost += float(amount or 0)
            units.append({
                'cng': bool(is_cng),
                'qty': float(qty or 0),
                'dist': float(dist or 0),
                'eff_qty': float(eff_qty or 0),
            })
        first = self.search(domain, order=order, limit=1)
        return {
            'cost': cost,
            'currency': first.currency_id.name if first and first.currency_id else 'INR',
            'units': units,
        }
