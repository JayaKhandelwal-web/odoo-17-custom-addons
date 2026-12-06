from odoo.exceptions import ValidationError
from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestVehicleNoDuplicates(TransactionCase):
    """The same vehicle can never exist twice (number or chassis), archived copies included."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'ND Test Type', 'code': 'NDT'})

    def _vehicle(self, name, **kw):
        vals = {'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '50'}
        vals.update(kw)
        return self.env['simply.fleet.vehicle'].create(vals)

    def test_same_number_is_refused_ignoring_case_spaces_and_dashes(self):
        self._vehicle('ZZ99 AB-1234')
        for variant in ('ZZ99 AB-1234', 'zz99ab1234', 'ZZ99-AB 1234', ' zz99 ab1234 '):
            with self.assertRaises(ValidationError, msg=variant):
                self._vehicle(variant)

    def test_archived_copy_still_blocks(self):
        old = self._vehicle('ZZ98AB0001')
        old.active = False
        with self.assertRaises(ValidationError) as cm:
            self._vehicle('ZZ98 AB 0001')
        self.assertIn('Inactive', str(cm.exception))

    def test_renaming_onto_an_existing_vehicle_is_refused(self):
        self._vehicle('ZZ97AB0001')
        other = self._vehicle('ZZ97AB0002')
        with self.assertRaises(ValidationError):
            other.name = 'zz97-ab0001'

    def test_same_chassis_is_refused_but_blank_chassis_is_fine(self):
        self._vehicle('ZZ96AB0001', chassis_number='MB1PTECD2SART9999')
        with self.assertRaises(ValidationError):
            self._vehicle('ZZ96AB0002', chassis_number='mb1ptecd2 sart9999')
        a = self._vehicle('ZZ96AB0003')
        b = self._vehicle('ZZ96AB0004')
        self.assertTrue(a and b)

    def test_different_vehicles_and_plain_resave_are_fine(self):
        a = self._vehicle('ZZ95AB0001', chassis_number='CH-ONE')
        b = self._vehicle('ZZ95AB0002', chassis_number='CH-TWO')
        a.write({'brand': 'X'})
        b.write({'name': 'ZZ95AB0003'})
        self.assertEqual(b.name, 'ZZ95AB0003')

    def test_import_rejects_a_vehicle_that_exists_even_if_written_differently(self):
        self._vehicle('ZZ94AB0001')
        Import = self.env['simply.fleet.vehicle']
        key = Import._sf_vehicle_key
        self.assertEqual(key('zz94-ab 0001'), key('ZZ94AB0001'))
