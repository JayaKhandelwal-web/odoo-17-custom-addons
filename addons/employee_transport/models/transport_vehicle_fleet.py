from odoo import api, fields, models


class TransportVehicleFleet(models.Model):
    """Extend transport.vehicle to link with simply.fleet.vehicle."""
    _inherit = 'transport.vehicle'

    fleet_vehicle_id = fields.Many2one(
        'simply.fleet.vehicle',
        string='Fleet Vehicle',
        help='Link this transport vehicle to a Simply Fleet vehicle record.',
        tracking=True,
        ondelete='set null',
    )

    @api.onchange('fleet_vehicle_id')
    def _onchange_fleet_vehicle_id(self):
        """Auto-fill transport vehicle fields from the linked fleet vehicle."""
        v = self.fleet_vehicle_id
        if not v:
            return
        self.name = v.name or self.name
        if v.vehicle_root:
            self.registration_no = v.vehicle_root
        if v.color:
            self.color = v.color
        if v.driver_id:
            self.driver_id = v.driver_id
        # Fuel type selections match between both modules
        if v.fuel_type in ('petrol', 'diesel', 'cng', 'electric'):
            self.fuel_type = v.fuel_type

    def action_open_fleet_vehicle(self):
        """Open the linked Simply Fleet vehicle record."""
        self.ensure_one()
        if not self.fleet_vehicle_id:
            return
        return {
            'type': 'ir.actions.act_window',
            'name': 'Fleet Vehicle',
            'res_model': 'simply.fleet.vehicle',
            'view_mode': 'form',
            'res_id': self.fleet_vehicle_id.id,
        }


class SimplyFleetVehicleTransport(models.Model):
    """Extend simply.fleet.vehicle to show linked transport data."""
    _inherit = 'simply.fleet.vehicle'

    transport_vehicle_ids = fields.One2many(
        'transport.vehicle',
        'fleet_vehicle_id',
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
        """Open all transport trips for this fleet vehicle."""
        self.ensure_one()
        vehicle_ids = self.transport_vehicle_ids.ids
        return {
            'type': 'ir.actions.act_window',
            'name': 'Transport Trips',
            'res_model': 'transport.trip',
            'view_mode': 'tree,form',
            'domain': [('vehicle_id', 'in', vehicle_ids)],
        }
