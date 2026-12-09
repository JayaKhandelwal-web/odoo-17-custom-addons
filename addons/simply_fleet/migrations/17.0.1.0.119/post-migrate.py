import logging

from odoo import SUPERUSER_ID, api

_logger = logging.getLogger(__name__)


def migrate(cr, version):
    """Recalculate the mileage of full-tank fill-ups that follow partial fill-ups.

    A full tank used to be divided by the distance since the previous entry only, even when
    that entry was a partial fill-up (giving e.g. 0.8 km/l). It now covers everything since
    the previous full tank. Only vehicles that have at least one partial fill-up are touched."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    cr.execute("""
        SELECT DISTINCT vehicle_id FROM simply_fleet_fuel_log
         WHERE fill_type = 'partial' AND vehicle_id IS NOT NULL
    """)
    vehicle_ids = [r[0] for r in cr.fetchall()]
    Log = env['simply.fleet.fuel.log']
    for vid in vehicle_ids:
        Log._update_chronological_chain(vid)
    _logger.info("simply_fleet: recalculated fill-up mileage for %s vehicles", len(vehicle_ids))
