from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """Add the missing standard vehicle types (Motorcycle, Generator, Mover,
    Loader, Mixer) and order them like the original app. Idempotent."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    env['simply.fleet.vehicle.type']._sf_ensure_standard_types()
