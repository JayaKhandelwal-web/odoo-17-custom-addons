from datetime import date, datetime

from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestVehicleOdometer(TransactionCase):
    """current_odometer, custom_specs_display and the status helpers."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'VO Test Type', 'code': 'VOT'})

    def _vehicle(self, name, **kw):
        vals = {'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '50'}
        vals.update(kw)
        return self.env['simply.fleet.vehicle'].create(vals)

    def _log(self, vehicle, odometer, when):
        return self.env['simply.fleet.fuel.log'].create({
            'vehicle_id': vehicle.id, 'liters': 10.0, 'price_per_liter': 100.0,
            'station_type': 'petrol_pump', 'fuel_type': 'petrol',
            'odometer': odometer, 'datetime': when,
        })

    def _mileage(self, vehicle, end_km, day):
        return self.env['simply.fleet.mileage'].create({
            'vehicle_id': vehicle.id, 'date': day, 'start_km': 0.0, 'end_km': end_km,
        })

    def test_none_falls_back_to_initial(self):
        self.assertEqual(self._vehicle('VO-1', initial_odometer=700.0).current_odometer, 700.0)

    def test_latest_dated_reading_wins_even_if_lower(self):
        veh = self._vehicle('VO-2', initial_odometer=10.0)
        self._log(veh, 4000, datetime(2026, 1, 1, 10))
        self._log(veh, 5000, datetime(2026, 1, 3, 10))
        self.assertEqual(veh.current_odometer, 5000.0)
        veh.write({'odometer_manual': 4500.0, 'odometer_manual_date': datetime(2026, 1, 5, 10)})
        self.assertEqual(veh.current_odometer, 4500.0)

    def test_mileage_competes_by_date(self):
        veh = self._vehicle('VO-3')
        self._log(veh, 1000, datetime(2026, 1, 1, 10))
        self._mileage(veh, 1500.0, date(2026, 2, 1))
        self.assertEqual(veh.current_odometer, 1500.0)
        self._log(veh, 1800, datetime(2026, 3, 1, 10))
        self.assertEqual(veh.current_odometer, 1800.0)

    def test_zero_readings_ignored(self):
        veh = self._vehicle('VO-4', initial_odometer=50.0)
        self._mileage(veh, 0.0, date(2026, 1, 2))
        self.assertEqual(veh.current_odometer, 50.0)

    def test_manual_override_and_tie_takes_higher(self):
        veh = self._vehicle('VO-5')
        self._log(veh, 1000, datetime(2026, 1, 1, 10))
        veh.write({'odometer_manual': 1200.0, 'odometer_manual_date': datetime(2026, 1, 2, 9)})
        self.assertEqual(veh.current_odometer, 1200.0)
        self._log(veh, 1100, datetime(2026, 1, 2, 9))
        self.assertEqual(veh.current_odometer, 1200.0)
        self._log(veh, 1300, datetime(2026, 1, 2, 9))
        self.assertEqual(veh.current_odometer, 1300.0)

    def test_deleting_log_recomputes(self):
        veh = self._vehicle('VO-6', initial_odometer=5.0)
        log = self._log(veh, 900, datetime(2026, 1, 1, 10))
        self.assertEqual(veh.current_odometer, 900.0)
        log.unlink()
        self.assertEqual(veh.current_odometer, 5.0)

    def test_custom_specs_display(self):
        veh = self._vehicle('VO-7', custom_specs='[{"name": "Axles", "value": "3"}, {"name": "Colour", "value": "Red"}]')
        self.assertEqual(veh.custom_specs_display, 'Axles: 3; Colour: Red')
        veh.custom_specs = '{broken'
        self.assertEqual(veh.custom_specs_display, '')
        veh.custom_specs = False
        self.assertEqual(veh.custom_specs_display, '')
        veh.custom_specs = '"a string"'
        self.assertEqual(veh.custom_specs_display, '')

    def test_vehicle_type_name_stored(self):
        self.assertEqual(self._vehicle('VO-8').vehicle_type_name, 'VO Test Type')

    def test_status_helpers(self):
        veh = self._vehicle('VO-9')
        self.assertEqual((veh._sf_status(), veh._sf_operational_status()), ('Active', 'In Service'))
        veh.state = 'maintenance'
        self.assertEqual((veh._sf_status(), veh._sf_operational_status()), ('Active', 'Out of Service'))
        veh.state = 'inactive'
        self.assertEqual((veh._sf_status(), veh._sf_operational_status()), ('Inactive', '-'))
        veh.write({'state': 'active', 'active': False})
        self.assertEqual((veh._sf_status(), veh._sf_operational_status()), ('Inactive', '-'))

    def test_unit_label(self):
        self.assertEqual(self._vehicle('VO-10', primary_meter='hours')._sf_odometer_unit(), 'Hours')
        self.assertEqual(self._vehicle('VO-11', primary_meter='miles')._sf_odometer_unit(), 'Miles')
        self.assertEqual(self._vehicle('VO-12')._sf_odometer_unit(), 'Km')

    def test_same_day_mileage_counts_as_end_of_day(self):
        veh = self._vehicle('VO-13')
        self._log(veh, 2000, datetime(2026, 4, 1, 22, 0))
        self._mileage(veh, 1900.0, date(2026, 4, 1))  # 23:59:59 that day -> later than the 22:00 fuel log
        self.assertEqual(veh.current_odometer, 1900.0)

    def test_status_ranks(self):
        veh = self._vehicle('VO-14')
        self.assertEqual((veh.sf_status_rank, veh.sf_operational_rank), (0, 0))
        veh.state = 'maintenance'
        self.assertEqual((veh.sf_status_rank, veh.sf_operational_rank), (1, 1))
        veh.state = 'inactive'
        self.assertEqual((veh.sf_status_rank, veh.sf_operational_rank), (2, 2))
        veh.write({'state': 'active', 'active': False})
        self.assertEqual((veh.sf_status_rank, veh.sf_operational_rank), (2, 2))
        veh.active = True
        self.assertEqual(veh.sf_status_rank, 0)
