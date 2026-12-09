from datetime import datetime

from odoo.exceptions import AccessError, UserError
from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestVehicleDelete(TransactionCase):
    """sf_delete_vehicle cascades operational records and blocks on others."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'VD Test Type', 'code': 'VDT-X'})
        cls.Vehicle = cls.env['simply.fleet.vehicle']
        cls.manager = cls.env['res.users'].create({
            'name': 'VD Manager', 'login': 'vd_manager',
            'groups_id': [(6, 0, [
                cls.env.ref('base.group_user').id,
                cls.env.ref('simply_fleet.group_simply_fleet_manager').id,
            ])],
        })
        cls.fleet_user = cls.env['res.users'].create({
            'name': 'VD User', 'login': 'vd_user',
            'groups_id': [(6, 0, [
                cls.env.ref('base.group_user').id,
                cls.env.ref('simply_fleet.group_simply_fleet_user').id,
            ])],
        })

    def _vehicle(self, name):
        return self.Vehicle.create({
            'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '50',
        })

    def _fillup(self, vehicle):
        return self.env['simply.fleet.fuel.log'].create({
            'vehicle_id': vehicle.id, 'liters': 10.0, 'price_per_liter': 100.0,
            'station_type': 'petrol_pump', 'fuel_type': 'petrol', 'odometer': 100,
            'datetime': datetime(2026, 1, 1, 10, 0, 0),
        })

    def test_vehicle_with_fillups_cannot_be_deleted(self):
        """Fill-ups can not be deleted for now, so neither can a vehicle that has some."""
        veh = self._vehicle('VD-1B')
        fillup = self._fillup(veh)
        with self.assertRaises(AccessError):
            veh.sf_delete_vehicle()
        self.assertTrue(veh.exists())
        self.assertTrue(fillup.exists())

    def test_delete_cascades_children(self):
        veh = self._vehicle('VD-1')
        task = self.env['simply.fleet.service.task'].create({'name': 'VD task'})
        reminder = self.env['simply.fleet.maintenance.reminder'].create({
            'vehicle_id': veh.id, 'task_id': task.id,
        })
        etask = self.env['simply.fleet.expense.task'].create({'name': 'VD exp'})
        renewal = self.env['simply.fleet.vehicle.renewal'].create({
            'vehicle_id': veh.id, 'task_id': etask.id,
        })
        self.assertTrue(veh.sf_delete_vehicle())
        self.assertFalse(veh.exists())
        self.assertFalse(reminder.exists())
        self.assertFalse(renewal.exists())

    def test_blocked_by_timesheet_message_and_nothing_deleted(self):
        veh = self._vehicle('VD-2')
        fillup = self._fillup(veh)
        emp = self.env['hr.employee'].create({'name': 'VD Emp'})
        self.env['simply.fleet.daily.timesheet'].create({
            'vehicle_id': veh.id, 'employee_id': emp.id,
        })
        with self.assertRaises(UserError) as ctx:
            veh.sf_delete_vehicle()
        msg = str(ctx.exception)
        self.assertIn('1 timesheets', msg)
        self.assertIn('Inactive', msg)
        self.assertTrue(veh.exists())
        self.assertTrue(fillup.exists())

    def test_user_without_unlink_right_refused(self):
        veh = self._vehicle('VD-3')
        with self.assertRaises(AccessError):
            veh.with_user(self.fleet_user).sf_delete_vehicle()
        self.assertTrue(veh.exists())

    def test_manager_can_delete(self):
        veh = self._vehicle('VD-4')
        veh.with_user(self.manager).sf_delete_vehicle()
        self.assertFalse(veh.exists())

    def test_new_cascade_models_deleted_through_orm(self):
        veh = self._vehicle('VD-5')
        issue = self.env['simply.fleet.issue'].create({'vehicle_id': veh.id, 'name': 'VD issue'})
        mileage = self.env['simply.fleet.mileage'].create({'vehicle_id': veh.id})
        image = self.env['simply.fleet.vehicle.image'].create({
            'vehicle_id': veh.id, 'image': 'iVBORw0KGgo=', 'name': 'VD img',
        })
        veh.sf_delete_vehicle()
        self.assertFalse(issue.exists())
        self.assertFalse(mileage.exists())
        self.assertFalse(image.exists())

    def test_trip_expense_blocks(self):
        veh = self._vehicle('VD-6')
        trip = self.env['simply.fleet.trip'].create({
            'vehicle_id': veh.id, 'departure_datetime': datetime(2026, 1, 1, 8, 0, 0),
        })
        self.env['simply.fleet.trip.income'].create({
            'trip_id': trip.id, 'vehicle_id': veh.id, 'date': '2026-01-01',
            'description': 'VD income', 'amount': 1.0,
        })
        with self.assertRaises(UserError) as ctx:
            veh.sf_delete_vehicle()
        msg = str(ctx.exception)
        self.assertIn('1 trips', msg)
        self.assertIn('1 trip incomes', msg)

    def test_booking_blocks_even_without_read_access(self):
        if 'fleet.booking' not in self.env:
            self.skipTest('fleet_booking not installed')
        veh = self._vehicle('VD-7')
        self.env['fleet.booking'].create({'vehicle_id': veh.id})
        # count is read as sudo, so a manager without booking rights is still blocked
        with self.assertRaises(UserError) as ctx:
            veh.with_user(self.manager).sf_delete_vehicle()
        self.assertIn('bookings', str(ctx.exception))
        self.assertTrue(veh.exists())
