import base64

from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged

HEAD = ("Vehicle Name/License/VIN,Trip By,Departure,Departure Location,Departure Odometer,"
        "Arrival,Arrival Location,Arrival Odometer,Comments\n")


@tagged('post_install', '-at_install')
class TestTripImportExport(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'TI Type', 'code': 'TIT'})
        cls.vehicle = cls.env['simply.fleet.vehicle'].create(
            {'name': 'TI-2001', 'vehicle_type_id': vtype.id, 'fuel_tank_capacity': '50'})
        cls.Trip = cls.env['simply.fleet.trip']
        cls.env.user.tz = 'Asia/Kolkata'

    def _b64(self, body):
        return base64.b64encode((HEAD + body).encode())

    def _mapping(self, preview):
        return {str(c['index']): c['field'] for c in preview['columns'] if c['field']}

    def test_preview_auto_maps_original_sample_headers(self):
        prev = self.Trip.sf_trip_import_preview(self._b64("TI-2001,,12/27/2026 6:51,Home,10,12/27/2026 8:34,Office,30,x\n"), 't.csv')
        fields = [c['field'] for c in prev['columns']]
        self.assertEqual(fields, ['vehicle', 'driver', 'departure', 'departure_location', 'start_odo',
                                  'arrival', 'arrival_location', 'end_odo', 'comments'])
        self.assertEqual(prev['total'], 1)

    def test_import_creates_trips_in_user_timezone(self):
        body = ("TI-2001,,12/27/2026 6:51,Home,10,12/27/2026 8:34,Office,30,done\n"
                "ti-2001,,12/28/2026 10:00,A,100,,,,still going\n")
        prev = self.Trip.sf_trip_import_preview(self._b64(body), 't.csv')
        fmts = {'departure': 'MM/DD/YYYY', 'arrival': 'MM/DD/YYYY'}
        res = self.Trip.sf_trip_import(self._b64(body), 't.csv', self._mapping(prev), fmts, False)
        self.assertEqual(res['created'], 2)
        trips = self.Trip.search([('vehicle_id', '=', self.vehicle.id)], order='departure_datetime')
        self.assertEqual(trips[0].status, 'completed')
        self.assertEqual(trips[0].trip_distance, 20.0)
        self.assertEqual(str(trips[0].departure_datetime), '2026-12-27 01:21:00')   # 06:51 IST -> UTC
        self.assertEqual(trips[1].status, 'in_progress')

    def test_one_bad_row_blocks_everything(self):
        body = ("TI-2001,,12/27/2026 6:51,,,,,,ok\n"
                "NOPE,,12/27/2026 6:51,,,,,,bad vehicle\n"
                "TI-2001,,12/28/2026 10:00,,,12/28/2026 9:00,,,arrives before leaving\n")
        prev = self.Trip.sf_trip_import_preview(self._b64(body), 't.csv')
        res = self.Trip.sf_trip_import(self._b64(body), 't.csv', self._mapping(prev),
                                       {'departure': 'MM/DD/YYYY', 'arrival': 'MM/DD/YYYY'}, False)
        self.assertEqual(res['created'], 0)
        self.assertEqual([e['line'] for e in res['errors']], [3, 4])
        self.assertFalse(self.Trip.search([('vehicle_id', '=', self.vehicle.id)]))

    def test_import_needs_date_format_and_csv(self):
        body = "TI-2001,,12/27/2026 6:51,,,,,,\n"
        prev = self.Trip.sf_trip_import_preview(self._b64(body), 't.csv')
        res = self.Trip.sf_trip_import(self._b64(body), 't.csv', self._mapping(prev), {}, False)
        self.assertEqual(res['created'], 0)
        self.assertEqual(res['error_count'], 1)
        with self.assertRaises(UserError):
            self.Trip.sf_trip_import_preview(self._b64(body), 't.txt')

    def test_export_csv_matches_original_format(self):
        trip = self.Trip.create({
            'vehicle_id': self.vehicle.id, 'status': 'completed',
            'departure_datetime': '2026-10-01 07:52:20', 'arrival_datetime': '2026-10-01 07:58:18',
            'start_odo': 100, 'end_odo': 101})
        text = self.Trip.sf_trip_export_csv(trip.ids)
        lines = text.split('\n')
        self.assertEqual(lines[0], 'Vehicle,Status,Departure Date and Time,Depature Location,'
                                   'Arrival Date and Time,Arrival Location,Trip Distance,Trip Time,Trip By')
        self.assertEqual(lines[1], 'TI-2001,Completed,2026-10-01 13.22.20,,2026-10-01 13.28.18,,1,00:05:58,')
        self.assertFalse(text.endswith('\n'))

    def test_export_pdf_and_costs(self):
        trip = self.Trip.create({
            'vehicle_id': self.vehicle.id, 'status': 'in_progress', 'departure_datetime': '2026-10-01 07:52:20'})
        data = base64.b64decode(self.Trip.sf_trip_export_pdf(trip.ids, 'Mon Dec 07 2026'))
        self.assertTrue(data.startswith(b'%PDF'))
        self.assertIn(b'/MediaBox [ 0 0 1190.551 841.8898 ]', data)
        res = self.Trip.sf_trip_costs(trip.ids)
        self.assertEqual(res['costs'], {})
        self.assertTrue(res['currency'])


@tagged("post_install", "-at_install")
class TestTimesheetExport(TransactionCase):
    def setUp(self):
        super().setUp()
        vtype = self.env['simply.fleet.vehicle.type'].create({'name': 'TS Type', 'code': 'TST'})
        vehicle = self.env['simply.fleet.vehicle'].create(
            {'name': 'TS-TEST-1', 'vehicle_type_id': vtype.id, 'fuel_tank_capacity': '50'})
        employee = self.env['hr.employee'].create({'name': 'Test Driver'})
        self.rec = self.env['simply.fleet.daily.timesheet'].create({
            'vehicle_id': vehicle.id, 'employee_id': employee.id, 'date': '2026-12-07',
        })

    def test_csv_matches_original(self):
        text = self.env['simply.fleet.daily.timesheet'].sf_timesheet_export_csv([self.rec.id])
        self.assertEqual(
            text,
            '﻿"Name","Vehicle Name","Date"\n"Test Driver","TS-TEST-1","Dec 7, 2026"')

    def test_pdf_is_a4_landscape(self):
        b64 = self.env['simply.fleet.daily.timesheet'].sf_timesheet_export_pdf([self.rec.id], 'now')
        pdf = base64.b64decode(b64)
        self.assertTrue(pdf.startswith(b'%PDF'))
        self.assertIn(b'/MediaBox [ 0 0 841.8898 595.2756 ]', pdf)
