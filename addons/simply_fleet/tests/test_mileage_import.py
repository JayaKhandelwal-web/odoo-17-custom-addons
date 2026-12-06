import base64

from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged

HEAD = "Vehicle,Entered By,Date,Starting Odo,Ending Odo,Distance,Comments\n"


@tagged('post_install', '-at_install')
class TestMileageImport(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'MI Type', 'code': 'MIT'})
        cls.vehicle = cls.env['simply.fleet.vehicle'].create(
            {'name': 'MI-1001', 'vehicle_type_id': vtype.id, 'fuel_tank_capacity': '50'})
        cls.Mileage = cls.env['simply.fleet.mileage']

    def _imp(self, body, dry_run=False, name='m.csv'):
        return self.Mileage.sf_mileage_import(base64.b64encode((HEAD + body).encode()), name, dry_run)

    def test_valid_rows_are_created(self):
        res = self._imp("MI-1001,,2026-12-01,100,160,,odo row\nmi-1001,,02-12-2026,,,40,distance row\n")
        self.assertEqual(res['created'], 2)
        recs = self.Mileage.search([('vehicle_id', '=', self.vehicle.id)], order='date')
        self.assertEqual(recs[0].distance, 60.0)
        self.assertFalse(recs[0].is_distance_entry)
        self.assertEqual(recs[1].distance, 40.0)
        self.assertTrue(recs[1].is_distance_entry)

    def test_dry_run_creates_nothing(self):
        res = self._imp("MI-1001,,2026-12-01,100,160,,x\n", dry_run=True)
        self.assertEqual(res['error_count'], 0)
        self.assertFalse(self.Mileage.search([('vehicle_id', '=', self.vehicle.id)]))

    def test_one_bad_row_blocks_everything(self):
        res = self._imp("MI-1001,,2026-12-01,100,160,,ok\nNOPE,,2026-12-01,1,2,,bad vehicle\n"
                        "MI-1001,,2026-12-01,50,20,,end below start\nMI-1001,,2026-99-99,1,2,,bad date\n")
        self.assertEqual(res['created'], 0)
        self.assertEqual(res['error_count'], 3)
        self.assertEqual([e['line'] for e in res['errors']], [3, 4, 5])
        self.assertFalse(self.Mileage.search([('vehicle_id', '=', self.vehicle.id)]))

    def test_wrong_file_type_and_missing_columns(self):
        with self.assertRaises(UserError):
            self._imp("MI-1001,,2026-12-01,1,2,,x\n", name='m.xlsx')
        with self.assertRaises(UserError):
            self.Mileage.sf_mileage_import(base64.b64encode(b"Foo,Bar\n1,2\n"), 'm.csv', True)

    def test_export_pdf_is_a_real_pdf_with_original_layout(self):
        self._imp("MI-1001,,2026-12-01,100,160,,odo row\nMI-1001,,2026-12-02,,,40,distance row\n")
        recs = self.Mileage.search([('vehicle_id', '=', self.vehicle.id)], order='date')
        data = base64.b64decode(self.Mileage.sf_mileage_export_pdf(recs.ids, 'Sun Dec 06 2026 22:41:31 GMT+0530'))
        self.assertTrue(data.startswith(b'%PDF'))
        self.assertIn(b'/MediaBox [ 0 0 1190.551 841.8898 ]', data)   # A3 landscape, like the original
        self.assertEqual(self.Mileage.sf_mileage_export_pdf([], '')[:4], base64.b64encode(b'%PDF')[:4].decode())
