import base64

from odoo.exceptions import AccessError, UserError
from odoo.tests.common import TransactionCase, tagged

HEADER = ('Vehicle Name,Vehicle Type,Fuel Tank Capacity,Make,Year,Group,Fuel Type,'
          'Primary Meter,Purchase Price,Starting Odo,Asset Condition\n')


@tagged('post_install', '-at_install')
class TestVehicleImport(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.manager = cls.env['res.users'].create({
            'name': 'VI Manager', 'login': 'vi_manager',
            'groups_id': [(6, 0, [
                cls.env.ref('base.group_user').id,
                cls.env.ref('simply_fleet.group_simply_fleet_manager').id,
            ])],
        })
        cls.fleet_user = cls.env['res.users'].create({
            'name': 'VI User', 'login': 'vi_user',
            'groups_id': [(6, 0, [
                cls.env.ref('base.group_user').id,
                cls.env.ref('simply_fleet.group_simply_fleet_user').id,
            ])],
        })
        cls.Vehicle = cls.env['simply.fleet.vehicle'].with_user(cls.manager)
        cls.mapping = {'name': 0, 'vehicle_type': 1, 'fuel_tank_capacity': 2, 'brand': 3,
                       'year': 4, 'group': 5, 'fuel_type': 6, 'primary_meter': 7,
                       'purchase_price': 8, 'initial_odometer': 9, 'asset_condition': 10}

    def _b64(self, text, encoding='utf-8-sig'):
        return base64.b64encode(text.encode(encoding))

    def _run(self, text, dry_run, vehicle=None, **kw):
        return (self.Vehicle if vehicle is None else vehicle).sf_vehicle_import_run(
            self._b64(text), kw.get('filename', 'v.csv'), self.mapping, dry_run)

    def _count(self):
        return self.env['simply.fleet.vehicle'].with_context(active_test=False).search_count([])

    def test_preview_suggests_mapping(self):
        res = self.Vehicle.sf_vehicle_import_preview(
            self._b64(HEADER + 'Truck A,Truck,60,Tata,2020,G1,Diesel,Kilometers,10,5,1 Good\n'),
            'v.csv')
        self.assertEqual(res['row_count'], 1)
        self.assertEqual(res['suggested_mapping']['name'], 0)
        self.assertEqual(res['suggested_mapping']['fuel_tank_capacity'], 2)
        self.assertEqual(res['suggested_mapping']['initial_odometer'], 9)
        required = {t['key'] for t in res['targets'] if t['required']}
        self.assertEqual(required, {'name', 'vehicle_type', 'fuel_tank_capacity'})

    def test_dry_run_writes_nothing_and_lists_will_create(self):
        before = self._count()
        types_before = self.env['simply.fleet.vehicle.type'].search_count([])
        res = self._run(HEADER + 'VI Dry,ZZ Brand New Type,50,Tata,2020,ZZ New Group,'
                        'Gas/Petrol,Kilometers,10,5,2 Fair\n', True)
        self.assertTrue(res['ok'])
        self.assertEqual(res['created_count'], 0)
        self.assertEqual(res['will_create']['vehicle_types'], ['ZZ Brand New Type'])
        self.assertEqual(res['will_create']['groups'], ['ZZ New Group'])
        self.assertEqual(self._count(), before)
        self.assertEqual(self.env['simply.fleet.vehicle.type'].search_count([]), types_before)

    def test_real_run_creates_and_normalises(self):
        res = self._run(HEADER + 'vi real,zz imp type,50,Tata,2020,ZZ Imp Group,'
                        'Gas/Petrol,Miles,"1,000",5,1 Good\n'
                        'vi real 2,ZZ IMP TYPE,40,,,zz imp group,,,,,\n', False)
        self.assertTrue(res['ok'], res)
        self.assertEqual(res['created_count'], 2)
        veh = self.env['simply.fleet.vehicle'].search([('name', '=', 'VI REAL')])
        self.assertEqual(veh.fuel_type, 'petrol')
        self.assertEqual(veh.primary_meter, 'miles')
        self.assertEqual(veh.asset_condition, 'good')
        self.assertEqual(veh.purchase_price, 1000.0)
        self.assertEqual(veh.year, 2020)
        other = self.env['simply.fleet.vehicle'].search([('name', '=', 'VI REAL 2')])
        self.assertEqual(veh.vehicle_type_id, other.vehicle_type_id)  # created once, ci
        self.assertEqual(veh.group_id, other.group_id)
        self.assertEqual(self.env['simply.fleet.vehicle.type'].search_count(
            [('name', '=ilike', 'zz imp type')]), 1)

    def test_any_error_writes_nothing_with_line_numbers(self):
        before = self._count()
        res = self._run(HEADER + 'VI OK,Truck,50,,,,,,,,\n'
                        'VI Bad,Truck,50,,1800,,,,-5,,\n'
                        'vi ok,Truck,50,,,,,,,,\n', False)
        self.assertFalse(res['ok'])
        self.assertEqual(res['created_count'], 0)
        lines = {r['line']: r['errors'] for r in res['rows']}
        self.assertEqual(sorted(lines), [3, 4])
        self.assertTrue(any('Year' in e for e in lines[3]))
        self.assertTrue(any('negative' in e for e in lines[3]))
        self.assertTrue(any('Duplicate' in e for e in lines[4]))
        self.assertEqual(self._count(), before)

    def test_duplicate_of_existing_incl_archived_rejected(self):
        vtype = self.env['simply.fleet.vehicle.type'].search([], limit=1)
        self.env['simply.fleet.vehicle'].create({
            'name': 'VI Archived', 'vehicle_type_id': vtype.id,
            'fuel_tank_capacity': '10', 'active': False})
        res = self._run(HEADER + 'vi archived,Truck,50,,,,,,,,\n', True)
        self.assertFalse(res['ok'])
        self.assertIn('already exists', res['rows'][0]['errors'][0])

    def test_missing_required_and_bad_choice(self):
        res = self._run(HEADER + ',Truck,,,,,Steam,,,,\n', True)
        errs = ' | '.join(res['rows'][0]['errors'])
        self.assertIn('Vehicle Name is required', errs)
        self.assertIn('Fuel Tank Capacity is required', errs)
        self.assertIn('Fuel Type', errs)

    def test_unmapped_required_column_refused(self):
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_run(
                self._b64(HEADER + 'A,Truck,5,,,,,,,,\n'), 'v.csv', {'name': 0}, True)

    def test_non_manager_refused(self):
        user_model = self.env['simply.fleet.vehicle'].with_user(self.fleet_user)
        with self.assertRaises(AccessError):
            user_model.sf_vehicle_import_preview(self._b64(HEADER), 'v.csv')
        with self.assertRaises(AccessError):
            self._run(HEADER + 'A,Truck,5,,,,,,,,\n', False, vehicle=user_model)

    def test_rejects_non_csv_and_oversize_and_binary(self):
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_preview(self._b64(HEADER), 'v.xlsx')
        big = HEADER + ('A,Truck,5,,,,,,,,\n' * 150000)
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_preview(self._b64(big), 'v.csv')
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_preview(base64.b64encode(b'a,b\n\x00\x01'), 'v.csv')

    def test_row_limit(self):
        rows = HEADER + ''.join('R%s,Truck,5,,,,,,,,\n' % i for i in range(5001))
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_preview(self._b64(rows), 'v.csv')

    def test_semicolon_delimiter(self):
        res = self.Vehicle.sf_vehicle_import_preview(
            self._b64('Vehicle Name;Vehicle Type;Fuel Tank Capacity\nA;Truck;5\n'), 'v.csv')
        self.assertEqual(res['headers'], ['Vehicle Name', 'Vehicle Type', 'Fuel Tank Capacity'])

    def test_digit_named_header_and_int_index_mapping(self):
        text = 'Vehicle Name,Vehicle Type,Fuel Tank Capacity,2024\nVI D1,Truck,5,x\n'
        mapping = {'name': 'Vehicle Name', 'vehicle_type': 1, 'fuel_tank_capacity': 2,
                   'brand': '2024'}
        res = self.Vehicle.sf_vehicle_import_run(self._b64(text), 'v.csv', mapping, False)
        self.assertTrue(res['ok'], res)
        veh = self.env['simply.fleet.vehicle'].search([('name', '=', 'VI D1')])
        self.assertEqual(veh.brand, 'x')
        mapping['brand'] = '5'  # string => header name, never an index
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_import_run(self._b64(text), 'v.csv', mapping, True)

    def test_archived_type_and_group_are_row_errors(self):
        self.env['simply.fleet.vehicle.type'].create(
            {'name': 'ZZ Arch Type', 'code': 'ZZ_ARCH', 'active': False})
        self.env['simply.fleet.vehicle.group'].create({'name': 'ZZ Arch Group', 'active': False})
        res = self._run(HEADER + 'VI A1,ZZ Arch Type,5,,,,,,,,\nVI A2,Truck,5,,,ZZ Arch Group,,,,,\n', False)
        self.assertFalse(res['ok'])
        errs = {r['line']: ' '.join(r['errors']) for r in res['rows']}
        self.assertIn('Vehicle Type ZZ Arch Type is archived', errs[2])
        self.assertIn('Group ZZ Arch Group is archived', errs[3])
