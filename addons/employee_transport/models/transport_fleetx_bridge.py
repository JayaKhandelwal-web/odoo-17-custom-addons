from odoo import api, fields, models
import logging

_logger = logging.getLogger(__name__)


class TransportVehicleFleetX(models.Model):
    """Link transport.vehicle with fleetx.vehicle for live GPS tracking."""
    _inherit = 'transport.vehicle'

    fleetx_vehicle_id = fields.Many2one(
        'fleetx.vehicle',
        string='FleetX Vehicle',
        help='Link to FleetX GPS tracker — enables live location & speed pull on trips.',
        tracking=True,
        ondelete='set null',
    )

    # Live mirror fields (read-only; populated by action_sync_fleetx or trip GPS pull)
    fleetx_current_status = fields.Selection(
        related='fleetx_vehicle_id.current_status',
        string='FleetX Status',
        readonly=True,
    )
    fleetx_speed = fields.Float(
        related='fleetx_vehicle_id.speed',
        string='Live Speed (km/h)',
        readonly=True,
    )
    fleetx_last_updated = fields.Datetime(
        related='fleetx_vehicle_id.last_updated_at',
        string='GPS Last Seen',
        readonly=True,
    )
    fleetx_fuel_pct = fields.Float(
        related='fleetx_vehicle_id.fuel_percentage',
        string='Fuel %',
        readonly=True,
    )

    @api.onchange('fleetx_vehicle_id')
    def _onchange_fleetx_vehicle_id(self):
        """Auto-fill basic details from the FleetX vehicle record."""
        v = self.fleetx_vehicle_id
        if not v:
            return
        if v.vehicle_number:
            self.registration_no = v.vehicle_number
        if v.vehicle_name:
            self.name = v.vehicle_name
        if v.vehicle_make and v.vehicle_model:
            pass  # make/model stored as single char in transport; leave name as filled above

    def action_open_fleetx_live(self):
        """Open the linked FleetX vehicle record."""
        self.ensure_one()
        if not self.fleetx_vehicle_id:
            return
        return {
            'type': 'ir.actions.act_window',
            'name': 'FleetX Live Tracker',
            'res_model': 'fleetx.vehicle',
            'view_mode': 'form',
            'res_id': self.fleetx_vehicle_id.id,
        }

    def action_open_live_map(self):
        """Open Google Maps with the vehicle's last known location."""
        self.ensure_one()
        v = self.fleetx_vehicle_id
        if v and v.latitude and v.longitude:
            url = f"https://www.google.com/maps?q={v.latitude},{v.longitude}"
            return {'type': 'ir.actions.act_url', 'url': url, 'target': 'new'}


class TransportTripFleetX(models.Model):
    """Pull live GPS from FleetX into the trip's GPS fields."""
    _inherit = 'transport.trip'

    def action_sync_gps_from_fleetx(self):
        """Pull the latest lat/lng, speed, and speed violations from FleetX."""
        for trip in self:
            vehicle = trip.vehicle_id
            if not vehicle or not vehicle.fleetx_vehicle_id:
                continue
            fx = vehicle.fleetx_vehicle_id
            # Trigger a data refresh from the FleetX API
            try:
                fx.config_id.sync_vehicles()
            except Exception as e:
                _logger.warning("FleetX sync failed for trip %s: %s", trip.name, e)

            # Write the freshest values into the trip
            vals = {}
            if fx.latitude:
                vals['last_latitude'] = fx.latitude
            if fx.longitude:
                vals['last_longitude'] = fx.longitude
            vals['last_gps_update'] = fx.last_updated_at or fields.Datetime.now()

            # Speed violation check: count if current speed exceeds vehicle limit
            speed_limit = vehicle.speed_limit_kmh or 60
            if fx.speed and fx.speed > speed_limit:
                vals['speed_violations'] = trip.speed_violations + 1

            if vals:
                trip.write(vals)

        return {
            'type': 'ir.actions.client',
            'tag': 'display_notification',
            'params': {
                'title': 'GPS Synced',
                'message': 'Live location pulled from FleetX successfully.',
                'type': 'success',
            },
        }


class FleetXVehicleTransport(models.Model):
    """Add transport trip visibility from the FleetX vehicle side."""
    _inherit = 'fleetx.vehicle'

    transport_vehicle_ids = fields.One2many(
        'transport.vehicle',
        'fleetx_vehicle_id',
        string='Transport Vehicles',
    )
    transport_trip_count = fields.Integer(
        string='Transport Trips',
        compute='_compute_transport_trip_count',
    )

    @api.depends('transport_vehicle_ids', 'transport_vehicle_ids.trip_count')
    def _compute_transport_trip_count(self):
        for rec in self:
            rec.transport_trip_count = sum(
                tv.trip_count for tv in rec.transport_vehicle_ids
            )

    def action_view_transport_trips(self):
        self.ensure_one()
        vehicle_ids = self.transport_vehicle_ids.ids
        return {
            'type': 'ir.actions.act_window',
            'name': 'Transport Trips',
            'res_model': 'transport.trip',
            'view_mode': 'tree,form',
            'domain': [('vehicle_id', 'in', vehicle_ids)],
        }
