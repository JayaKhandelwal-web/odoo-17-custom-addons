import logging

from odoo import api, models

_logger = logging.getLogger(__name__)

_VEHICLE_FIELDS = [
    "name", "license_number", "vehicle_type_id", "brand", "model", "year", "chassis_number",
    "group_id", "assigned_user_ids", "initial_odometer", "current_odometer",
    "fuel_type", "dual_fuel", "fuel_type_secondary", "has_def", "fuel_tank_capacity", "fuel_tank_capacity_secondary",
    "purchase_price", "primary_meter", "active",
    "state", "asset_condition", "recommend_maintenance_schedule",
    "spec_width", "spec_height", "spec_length", "spec_weight", "spec_cargo_volume", "spec_max_payload",
    "front_tire_info", "front_tire_psi", "rear_tire_info", "rear_tire_psi",
    "fuel_quality", "oil", "oil_capacity", "custom_specs",
]


class SimplyFleetVehicleFormData(models.Model):
    _inherit = 'simply.fleet.vehicle'

    @api.model
    def sf_vehicle_form_bootstrap(self, vehicle_id=False):
        """Everything the vehicle Edit form needs, in ONE round trip.

        The form used to ask the server for these one after another (each
        trip costs time on a busy connection). Heavy binaries (the vehicle
        photo and the documents' files) are NOT included: the form fetches
        those afterwards, so it can open straight away. Every part runs with the
        caller's own access rights; a part they may not read comes back empty
        (exactly like before)."""
        env = self.env

        def safe(fn, default):
            try:
                return fn()
            except Exception:  # no access / optional data: the form still opens
                _logger.debug("sf_vehicle_form_bootstrap: part skipped", exc_info=True)
                return default

        Users = env['res.users']
        out = {
            'canManage': bool(safe(lambda: Users.has_group('simply_fleet.group_simply_fleet_manager'), False)),
            'isAdmin': bool(safe(lambda: Users.has_group('base.group_system'), False)),
            'vehicleTypes': env['simply.fleet.vehicle.type'].search_read([], ['id', 'name', 'code']),
            'groups': env['simply.fleet.vehicle.group'].search_read([], ['id', 'name', 'fleet_manager_ids']),
            'users': Users.search_read([('share', '=', False)], ['id', 'name']),
            'documentNames': env['simply.fleet.document.name'].search_read([], ['id', 'name']),
            'vehicleModels': safe(lambda: env['simply.fleet.vehicle.model'].search_read([], ['id', 'name', 'brand']), []),
            'agents': safe(lambda: env['simply.fleet.document.agent'].search_read([], ['id', 'name', 'phone'], order='name'), []),
            'vehicle': False, 'documents': [], 'extraImages': [], 'reminders': [], 'versions': [], 'equipment': [],
        }
        if not vehicle_id:
            return out
        vehicle = env['simply.fleet.vehicle'].browse(vehicle_id)
        recs = vehicle.read(_VEHICLE_FIELDS)
        out['vehicle'] = recs[0] if recs else False
        docs = env['simply.fleet.document'].search_read(
            [('vehicle_id', '=', vehicle_id)],
            ['id', 'document_name_id', 'agent_id', 'file_name', 'available_to_driver', 'custom_details', 'write_date'])
        out['documents'] = docs
        doc_ids = [d['id'] for d in docs]
        if doc_ids:
            out['extraImages'] = env['simply.fleet.document.image'].search_read(
                [('document_id', 'in', doc_ids)], ['id', 'document_id', 'file_name', 'sequence'], order='sequence, id')
            out['reminders'] = safe(lambda: env['simply.fleet.vehicle.renewal'].with_context(active_test=False).search_read(
                [('document_id', 'in', doc_ids)],
                ['document_id', 'due_date', 'recurring_interval_days', 'notify_before_days', 'notify_user_ids', 'notify_email_note']), [])
            out['versions'] = safe(lambda: env['simply.fleet.document.version'].search_read(
                [('document_id', 'in', doc_ids)], ['document_id', 'file_name', 'replaced_on', 'replaced_by_id'], order='id desc'), [])
        out['equipment'] = env['simply.fleet.equipment'].search_read(
            [('linked_vehicle_id', '=', vehicle_id)], ['id', 'name', 'equipment_type_id', 'license_number'])
        return out

    @api.model
    def sf_vehicle_photos(self, vehicle_id):
        """The vehicle photo and its linked equipment photos (fetched after the
        form is already on screen)."""
        vehicle = self.env['simply.fleet.vehicle'].browse(vehicle_id)
        equipment = self.env['simply.fleet.equipment'].search_read(
            [('linked_vehicle_id', '=', vehicle_id)], ['id', 'image_1920'])
        return {
            'image_1920': vehicle.read(['image_1920'])[0].get('image_1920') or '',
            'equipment': {e['id']: e['image_1920'] or '' for e in equipment},
        }
