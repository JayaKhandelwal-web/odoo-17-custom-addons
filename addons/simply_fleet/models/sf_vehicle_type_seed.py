import re

from odoo import api, models

# The original app's vehicle type list, in its display order.
_SF_STANDARD_VEHICLE_TYPES = (
    'Truck', 'Car', 'Pickup truck', 'Bus', 'Trailer', 'Van', 'Tow',
    'Motorcycle', 'Generator', 'Mover', 'Loader', 'Mixer',
)
# Only these are ever added; the others already exist on every database.
_SF_TYPES_TO_ADD = ('Motorcycle', 'Generator', 'Mover', 'Loader', 'Mixer')


def _sf_norm(value):
    return re.sub(r'\s+', '', (value or '')).lower()


class SimplyFleetVehicleTypeSeed(models.Model):
    _inherit = 'simply.fleet.vehicle.type'

    @api.model
    def _sf_ensure_standard_types(self):
        """Idempotently add the missing standard vehicle types and, when no
        one has customised the ordering yet, follow the original's order.
        Never deletes or renames anything."""
        types = self.with_context(active_test=False).search([])
        all_default_sequence = all(t.sequence == 10 for t in types)
        names = {_sf_norm(t.name) for t in types}
        codes = {_sf_norm(t.code) for t in types}
        order = {_sf_norm(n): i + 1 for i, n in enumerate(_SF_STANDARD_VEHICLE_TYPES)}
        for name in _SF_TYPES_TO_ADD:
            code = name  # existing codes mirror the name ('Pickup_truck')
            if _sf_norm(name) in names or _sf_norm(code) in codes:
                continue
            self.create({'name': name, 'code': code, 'sequence': 10})
            names.add(_sf_norm(name))
            codes.add(_sf_norm(code))
        if all_default_sequence:
            for vtype in self.with_context(active_test=False).search([]):
                position = order.get(_sf_norm(vtype.name))
                if position:
                    if vtype.sequence != position:
                        vtype.sequence = position
                elif vtype.sequence == 10:
                    vtype.sequence = 100  # custom types go after the standard ones
        return True
