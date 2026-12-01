from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """A vehicle's first fill-up must show no distance / efficiency (like the
    original app). The stored values were computed as odometer - 0, so reset
    them for the first log (odometer > 0) of every vehicle that has no explicit
    initial odometer. Odometer-replaced logs are already 0. The stored
    dependants (vehicle average efficiency, driver performance best/worst
    mileage) are then recomputed through the ORM. Idempotent."""
    cr.execute("""
        UPDATE simply_fleet_fuel_log l
           SET distance_travelled = 0.0,
               mileage = 0.0
          FROM (
                SELECT DISTINCT ON (f.vehicle_id) f.id
                  FROM simply_fleet_fuel_log f
                  JOIN simply_fleet_vehicle v ON v.id = f.vehicle_id
                 WHERE f.odometer > 0
                   AND COALESCE(v.initial_odometer, 0) = 0
                 ORDER BY f.vehicle_id, f.datetime ASC, f.id ASC
               ) first_log
         WHERE l.id = first_log.id
           AND (l.distance_travelled <> 0 OR l.mileage <> 0)
     RETURNING l.id, l.vehicle_id
    """)
    changed = cr.fetchall()
    if not changed:
        return
    env = api.Environment(cr, SUPERUSER_ID, {})
    log_ids = [row[0] for row in changed]
    vehicles = env['simply.fleet.vehicle'].with_context(active_test=False).browse(
        {row[1] for row in changed}).exists()
    env.add_to_compute(vehicles._fields['average_efficiency'], vehicles)
    if 'simply.fleet.driver.performance' in env:
        perf = env['simply.fleet.driver.performance'].search([('fuel_log_ids', 'in', log_ids)])
        for fname in ('best_mileage', 'worst_mileage'):
            env.add_to_compute(perf._fields[fname], perf)
    env.flush_all()
