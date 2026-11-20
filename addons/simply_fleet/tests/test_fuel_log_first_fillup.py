from datetime import datetime

from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestFuelLogFirstFillup(TransactionCase):
    """A vehicle's first fill-up shows no distance and no efficiency."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'FF Test Type', 'code': 'FFT'})
        cls.Log = cls.env['simply.fleet.fuel.log']

    def _vehicle(self, name, **kw):
        vals = {'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '50'}
        vals.update(kw)
        return self.env['simply.fleet.vehicle'].create(vals)

    def _log(self, vehicle, odometer, day, liters=10.0, **kw):
        vals = {
            'vehicle_id': vehicle.id,
            'liters': liters,
            'price_per_liter': 100.0,
            'station_type': 'petrol_pump',
            'fuel_type': 'petrol',
            'odometer': odometer,
            'datetime': datetime(2026, 1, day, 10, 0, 0),
        }
        vals.update(kw)
        return self.Log.create(vals)

    def test_first_log_has_no_distance_or_mileage(self):
        log = self._log(self._vehicle('FF-1'), 41200, 1)
        self.assertEqual(log.distance_travelled, 0.0)
        self.assertEqual(log.mileage, 0.0)

    def test_second_log_uses_first_odometer(self):
        veh = self._vehicle('FF-2')
        self._log(veh, 1000, 1)
        log2 = self._log(veh, 1300, 2, liters=20.0)
        self.assertEqual(log2.distance_travelled, 300.0)
        self.assertAlmostEqual(log2.mileage, 15.0)

    def test_initial_odometer_keeps_old_behaviour(self):
        veh = self._vehicle('FF-3', initial_odometer=1000.0)
        log = self._log(veh, 1200, 1, liters=20.0)
        self.assertEqual(log.distance_travelled, 200.0)
        self.assertAlmostEqual(log.mileage, 10.0)

    def test_odometer_replaced_is_zero(self):
        veh = self._vehicle('FF-4')
        self._log(veh, 5000, 1)
        log2 = self._log(veh, 100, 2, is_odometer_replaced=True,
                         odometer_replacement_reason='replaced')
        self.assertEqual(log2.distance_travelled, 0.0)
        self.assertEqual(log2.mileage, 0.0)

    def test_partial_then_full(self):
        veh = self._vehicle('FF-5')
        first = self._log(veh, 1000, 1, fill_type='partial')
        full = self._log(veh, 1200, 2, liters=20.0, fill_type='full')
        self.assertEqual(first.distance_travelled, 0.0)
        self.assertEqual(first.mileage, 0.0)
        self.assertEqual(full.distance_travelled, 200.0)
        self.assertGreater(full.mileage, 0.0)
