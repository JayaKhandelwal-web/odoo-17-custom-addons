#!/usr/bin/env python3
"""Create sample data for Employee Transport module."""
import odoo
from odoo import api, SUPERUSER_ID

odoo.tools.config.parse_config(['--config', '/etc/odoo/odoo.conf'])
registry = odoo.registry('odoo17')

with registry.cursor() as cr:
    env = api.Environment(cr, SUPERUSER_ID, {})

    # ── 1. Ensure driver flag field exists on hr.employee ──────────────────
    emp_model = env['hr.employee']

    # ── 2. Create / reuse 2 drivers ────────────────────────────────────────
    driver1 = emp_model.search([('name', '=', 'Ramesh Kumar')], limit=1)
    if not driver1:
        driver1 = emp_model.create({
            'name': 'Ramesh Kumar',
            'is_transport_driver': True,
            'job_title': 'Bus Driver',
        })
    else:
        driver1.write({'is_transport_driver': True})

    driver2 = emp_model.search([('name', '=', 'Suresh Patel')], limit=1)
    if not driver2:
        driver2 = emp_model.create({
            'name': 'Suresh Patel',
            'is_transport_driver': True,
            'job_title': 'Bus Driver',
        })
    else:
        driver2.write({'is_transport_driver': True})

    print(f"Drivers: {driver1.name} (ID {driver1.id}), {driver2.name} (ID {driver2.id})")

    # ── 3. Create 2 vehicles ────────────────────────────────────────────────
    v1 = env['transport.vehicle'].search([('registration_no', '=', 'MH12AB1234')], limit=1)
    if not v1:
        v1 = env['transport.vehicle'].create({
            'name': 'Tata Winger 01',
            'registration_no': 'MH12AB1234',
            'vehicle_type': 'van',
            'capacity': 12,
            'fuel_type': 'diesel',
            'color': 'White',
            'driver_id': driver1.id,
            'speed_limit_kmh': 60,
            'status': 'available',
        })
    print(f"Vehicle 1: {v1.name} (ID {v1.id})")

    v2 = env['transport.vehicle'].search([('registration_no', '=', 'MH14CD5678')], limit=1)
    if not v2:
        v2 = env['transport.vehicle'].create({
            'name': 'Force Traveller 02',
            'registration_no': 'MH14CD5678',
            'vehicle_type': 'minibus',
            'capacity': 17,
            'fuel_type': 'diesel',
            'color': 'Silver',
            'driver_id': driver2.id,
            'speed_limit_kmh': 60,
            'status': 'available',
        })
    print(f"Vehicle 2: {v2.name} (ID {v2.id})")

    # ── 4. Create 2 routes ──────────────────────────────────────────────────
    route1 = env['transport.route'].search([('code', '=', 'RT-001')], limit=1)
    if not route1:
        route1 = env['transport.route'].create({
            'name': 'City Centre → Tech Park',
            'code': 'RT-001',
            'origin_name': 'City Centre HQ',
            'origin_address': '1 MG Road, Pune 411001',
            'destination_name': 'Tech Park Campus',
            'destination_address': 'Hinjewadi Phase 1, Pune 411057',
            'shift_type': 'morning',
            'shift_time': 9.0,
            'total_distance_km': 22.5,
            'estimated_duration_min': 45,
            'is_night_route': False,
        })
    print(f"Route 1: {route1.name} (ID {route1.id})")

    # Add stops to route 1
    if not route1.stop_ids:
        env['transport.stop'].create([
            {
                'route_id': route1.id,
                'name': 'Shivaji Nagar Metro',
                'address': 'Shivaji Nagar, Pune',
                'stop_type': 'pickup',
                'sequence': 1,
            },
            {
                'route_id': route1.id,
                'name': 'Baner Junction',
                'address': 'Baner Road, Pune',
                'stop_type': 'pickup',
                'sequence': 2,
            },
            {
                'route_id': route1.id,
                'name': 'Wakad Bridge',
                'address': 'Wakad, Pune',
                'stop_type': 'drop',
                'sequence': 3,
            },
        ])

    route2 = env['transport.route'].search([('code', '=', 'RT-002')], limit=1)
    if not route2:
        route2 = env['transport.route'].create({
            'name': 'South Hub → North Campus',
            'code': 'RT-002',
            'origin_name': 'South Hub Office',
            'origin_address': 'Kothrud, Pune 411038',
            'destination_name': 'North Campus',
            'destination_address': 'Viman Nagar, Pune 411014',
            'shift_type': 'evening',
            'shift_time': 18.0,
            'total_distance_km': 18.0,
            'estimated_duration_min': 40,
            'is_night_route': False,
        })
    print(f"Route 2: {route2.name} (ID {route2.id})")

    if not route2.stop_ids:
        env['transport.stop'].create([
            {
                'route_id': route2.id,
                'name': 'Karve Road Stop',
                'address': 'Karve Road, Pune',
                'stop_type': 'pickup',
                'sequence': 1,
            },
            {
                'route_id': route2.id,
                'name': 'Aundh Signal',
                'address': 'Aundh, Pune',
                'stop_type': 'pickup',
                'sequence': 2,
            },
        ])

    # ── 5. Create 4 trips ───────────────────────────────────────────────────
    from datetime import date, datetime, time as dtime
    today = date.today().strftime('%Y-%m-%d')

    trips_data = [
        {
            'route_id': route1.id,
            'vehicle_id': v1.id,
            'driver_id': driver1.id,
            'date': today,
            'scheduled_departure': datetime.combine(date.today(), dtime(9, 0)),
            'state': 'confirmed',
        },
        {
            'route_id': route2.id,
            'vehicle_id': v2.id,
            'driver_id': driver2.id,
            'date': today,
            'scheduled_departure': datetime.combine(date.today(), dtime(18, 0)),
            'state': 'confirmed',
        },
        {
            'route_id': route1.id,
            'vehicle_id': v2.id,
            'driver_id': driver2.id,
            'date': today,
            'scheduled_departure': datetime.combine(date.today(), dtime(20, 30)),
            'state': 'draft',
            'is_night_shift': True,
        },
        {
            'route_id': route2.id,
            'vehicle_id': v1.id,
            'driver_id': driver1.id,
            'date': today,
            'scheduled_departure': datetime.combine(date.today(), dtime(14, 0)),
            'state': 'draft',
        },
    ]

    for i, tdata in enumerate(trips_data, 1):
        trip = env['transport.trip'].create(tdata)
        print(f"Trip {i}: {trip.name} | {trip.route_id.name} | {trip.state}")

    cr.commit()
    print("\nAll sample data created successfully!")
