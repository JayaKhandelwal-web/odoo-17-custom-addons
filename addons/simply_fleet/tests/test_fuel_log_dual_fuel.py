from datetime import datetime

from odoo.exceptions import ValidationError
from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestFuelLogDualFuel(TransactionCase):
    """Dual-fuel vehicles get efficiency per fuel; Distance stays per previous fill-up."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'DF Test Type', 'code': 'DFT'})
        cls.Log = cls.env['simply.fleet.fuel.log']

    def _vehicle(self, name, **kw):
        vals = {'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '50',
                'fuel_type': 'petrol', 'dual_fuel': True, 'fuel_type_secondary': 'cng',
                'fuel_tank_capacity_secondary': '12'}
        vals.update(kw)
        return self.env['simply.fleet.vehicle'].create(vals)

    def _log(self, vehicle, odometer, day, fuel, liters=10.0, fill_type='full', **kw):
        vals = {
            'vehicle_id': vehicle.id, 'liters': liters, 'price_per_liter': 100.0,
            'station_type': 'petrol_pump', 'fuel_type': fuel, 'fill_type': fill_type,
            'odometer': odometer, 'datetime': datetime(2026, 1, day, 10, 0, 0),
        }
        vals.update(kw)
        return self.Log.create(vals)

    def _series(self, veh):
        """petrol 1000, cng 1200, cng 1500 full, petrol 1600 full, cng partial, cng full."""
        return [
            self._log(veh, 1000, 1, 'petrol', 10),
            self._log(veh, 1200, 2, 'cng', 10),
            self._log(veh, 1500, 3, 'cng', 15),
            self._log(veh, 1600, 4, 'petrol', 5),
            self._log(veh, 1700, 5, 'cng', 4, fill_type='partial'),
            self._log(veh, 1900, 6, 'cng', 6),
        ]

    def test_per_fuel_values(self):
        l1, l2, l3, l4, l5, l6 = self._series(self._vehicle('DF-1'))
        self.assertEqual(l1.mileage, 0.0)                 # first petrol
        self.assertEqual(l2.mileage, 0.0)                 # first cng
        self.assertAlmostEqual(l3.mileage, 300 / 15)      # cng 1200 -> 1500
        self.assertAlmostEqual(l4.mileage, 600 / 5)       # petrol 1000 -> 1600
        self.assertEqual(l5.mileage, 0.0)                 # partial
        self.assertAlmostEqual(l6.mileage, 400 / 10)      # cng 1500 -> 1900, 6 + 4 litres

    def test_distance_is_not_per_fuel(self):
        l1, l2, l3, l4, l5, l6 = self._series(self._vehicle('DF-2'))
        self.assertEqual([l.distance_travelled for l in (l1, l2, l3, l4, l5, l6)],
                         [0.0, 200.0, 300.0, 100.0, 100.0, 200.0])

    def test_single_fuel_unchanged(self):
        veh = self._vehicle('DF-3', dual_fuel=False, fuel_type_secondary=False)
        self._log(veh, 1000, 1, 'petrol', 10)
        log2 = self._log(veh, 1300, 2, 'petrol', 20)
        self.assertAlmostEqual(log2.mileage, 15.0)

    def test_orm_and_chain_paths_agree(self):
        logs = self._series(self._vehicle('DF-4'))
        chain = [l.mileage for l in logs]
        recs = self.Log.concat(*logs)
        recs.with_context(fuel_log_creating=True)._compute_mileage()  # ORM path, directly
        orm = [l.mileage for l in logs]
        self.assertEqual([round(m, 6) for m in chain], [round(m, 6) for m in orm])
        self.assertEqual(chain, orm)
        # and the chain rewrite is idempotent
        self.Log._update_chronological_chain(logs[0].vehicle_id.id)
        logs[0].invalidate_recordset()
        self.assertEqual(chain, [l.mileage for l in logs])

    def test_editing_fuel_type_recomputes(self):
        l1, l2, l3, l4, l5, l6 = self._series(self._vehicle('DF-5'))
        l4.write({'fuel_type': 'cng'})   # 1600 becomes a cng full: 1500 -> 1600, 5 L
        self.assertAlmostEqual(l4.mileage, 100 / 5)
        self.assertEqual(l1.mileage, 0.0)
        self.assertAlmostEqual(l6.mileage, 300 / 10)  # now 1600 -> 1900, 6 + 4 L

    def test_switching_single_dual_recomputes(self):
        veh = self._vehicle('DF-6')
        l1, l2, l3, l4, l5, l6 = self._series(veh)
        self.assertAlmostEqual(l4.mileage, 120.0)
        veh.write({'dual_fuel': False})
        l4.invalidate_recordset()
        self.assertAlmostEqual(l4.mileage, 100 / 5)   # single-fuel rule: distance / litres
        veh.write({'dual_fuel': True})
        l4.invalidate_recordset()
        self.assertAlmostEqual(l4.mileage, 120.0)

    def test_missed_previous_fillup_is_zero(self):
        veh = self._vehicle('DF-7')
        self._log(veh, 1000, 1, 'cng', 10)
        log2 = self._log(veh, 1300, 2, 'cng', 10, missed_previous_fillup=True)
        self.assertEqual(log2.mileage, 0.0)


@tagged('post_install', '-at_install')
class TestDualFuelCombination(TransactionCase):
    """Dual fuel exists only for Petrol + CNG vehicles."""

    def _vehicle(self, name, **vals):
        vtype = self.env['simply.fleet.vehicle.type'].search([], limit=1)
        return self.env['simply.fleet.vehicle'].create(dict(
            name=name, vehicle_type_id=vtype.id, fuel_tank_capacity='50', **vals))

    def test_petrol_cng_allowed_both_ways(self):
        v1 = self._vehicle('ZZ DUAL A', fuel_type='petrol', dual_fuel=True, fuel_type_secondary='cng',
                              fuel_tank_capacity_secondary='12')
        v2 = self._vehicle('ZZ DUAL B', fuel_type='cng', dual_fuel=True, fuel_type_secondary='petrol',
                              fuel_tank_capacity_secondary='40')
        self.assertTrue(v1.dual_fuel and v2.dual_fuel)

    def test_diesel_cannot_be_dual_fuel(self):
        with self.assertRaises(ValidationError):
            self._vehicle('ZZ DUAL C', fuel_type='diesel', dual_fuel=True, fuel_type_secondary='cng')

    def test_petrol_with_non_cng_secondary_blocked(self):
        with self.assertRaises(ValidationError):
            self._vehicle('ZZ DUAL D', fuel_type='petrol', dual_fuel=True, fuel_type_secondary='diesel')

    def test_switching_existing_vehicle_to_diesel_while_dual_blocked(self):
        v = self._vehicle('ZZ DUAL E', fuel_type='petrol', dual_fuel=True, fuel_type_secondary='cng',
                              fuel_tank_capacity_secondary='12')
        with self.assertRaises(ValidationError):
            v.write({'fuel_type': 'diesel'})

    def test_single_fuel_vehicles_unaffected(self):
        v = self._vehicle('ZZ DUAL F', fuel_type='diesel')
        self.assertFalse(v.dual_fuel)


    def test_dual_fuel_needs_second_tank_capacity(self):
        with self.assertRaises(ValidationError):
            self._vehicle('ZZ DUAL G', fuel_type='petrol', dual_fuel=True, fuel_type_secondary='cng')
        v = self._vehicle('ZZ DUAL H', fuel_type='petrol', dual_fuel=True, fuel_type_secondary='cng',
                          fuel_tank_capacity_secondary='12')
        self.assertEqual(v.fuel_tank_capacity_secondary, '12')
