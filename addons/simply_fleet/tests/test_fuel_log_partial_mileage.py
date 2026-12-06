from datetime import datetime

from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestPartialMileage(TransactionCase):
    """A full tank after partial fill-ups is measured over everything since the previous full tank."""

    def _vehicle(self, name):
        vtype = self.env['simply.fleet.vehicle.type'].create({'name': 'PM Type ' + name, 'code': name})
        veh = self.env['simply.fleet.vehicle'].create(
            {'name': name, 'vehicle_type_id': vtype.id, 'fuel_tank_capacity': '300'})
        self.driver = self.env['hr.employee'].create({'name': 'PM Driver ' + name})
        return veh

    def _fill(self, veh, day, odo, liters, fill_type, fuel='diesel'):
        return self.env['simply.fleet.fuel.log'].create({
            'vehicle_id': veh.id, 'liters': liters, 'price_per_liter': 90.0,
            'station_type': 'petrol_pump', 'fuel_type': fuel, 'fill_type': fill_type,
            'odometer': odo, 'datetime': datetime(2026, 1, day, 10, 0, 0),
            'driver_id': self.driver.id, 'vehicle_driver_id': self.driver.id,
        })

    def test_full_after_partial_uses_distance_since_last_full(self):
        veh = self._vehicle('PM-1')
        self._fill(veh, 1, 48960, 208, 'full')
        p = self._fill(veh, 3, 49906, 97.5, 'partial')
        f = self._fill(veh, 4, 50111, 228, 'full')
        self.assertEqual(p.mileage, 0.0)
        self.assertAlmostEqual(f.mileage, (50111 - 48960) / (97.5 + 228), places=2)

    def test_two_partials_then_full(self):
        veh = self._vehicle('PM-2')
        self._fill(veh, 1, 1000, 100, 'full')
        self._fill(veh, 2, 1200, 50, 'partial')
        self._fill(veh, 3, 1300, 30, 'partial')
        f = self._fill(veh, 4, 1500, 120, 'full')
        self.assertAlmostEqual(f.mileage, 500 / 200.0, places=2)

    def test_full_after_full_unchanged(self):
        veh = self._vehicle('PM-3')
        self._fill(veh, 1, 1000, 100, 'full')
        f = self._fill(veh, 2, 1300, 60, 'full')
        self.assertAlmostEqual(f.mileage, 5.0, places=2)

    def test_back_dated_edit_recalculates(self):
        veh = self._vehicle('PM-4')
        self._fill(veh, 1, 1000, 100, 'full')
        f = self._fill(veh, 5, 1600, 100, 'full')
        self._fill(veh, 3, 1300, 50, 'partial')
        self.assertAlmostEqual(f.mileage, 600 / 150.0, places=2)
