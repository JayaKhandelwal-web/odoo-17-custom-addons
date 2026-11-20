import base64
from datetime import datetime, timedelta

from odoo.exceptions import UserError
from odoo.tests.common import TransactionCase, tagged

from ..models.sf_vehicle_listing import SF_VEHICLE_ORDER_KEYS, sf_downtime_seconds


def _dt(day, hour=0):
    return datetime(2026, 1, day, hour)


@tagged('post_install', '-at_install')
class TestVehicleDowntimeMaths(TransactionCase):
    """Pure period maths for the downtime KPI."""

    def test_no_transitions_active(self):
        self.assertEqual(sf_downtime_seconds('active', _dt(1), [], _dt(5)), 0)

    def test_no_transitions_out_of_service_counts_from_start(self):
        self.assertEqual(sf_downtime_seconds('maintenance', _dt(1), [], _dt(2)), 86400)

    def test_closed_and_open_periods(self):
        trans = [(_dt(2), 'maintenance'), (_dt(3), 'active'), (_dt(4), 'maintenance')]
        # day2->day3 closed (1d) + day4->day5 open (1d)
        self.assertEqual(sf_downtime_seconds('active', _dt(1), trans, _dt(5)), 2 * 86400)

    def test_inactive_time_not_counted(self):
        trans = [(_dt(2), 'inactive'), (_dt(3), 'maintenance'), (_dt(4), 'inactive')]
        self.assertEqual(sf_downtime_seconds('active', _dt(1), trans, _dt(9)), 86400)

    def test_initial_maintenance_then_recovery(self):
        self.assertEqual(sf_downtime_seconds('maintenance', _dt(1), [(_dt(1, 12), 'active')], _dt(9)), 12 * 3600)


@tagged('post_install', '-at_install')
class TestVehicleListing(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        VType = cls.env['simply.fleet.vehicle.type']
        cls.type_a = VType.create({'name': 'VL Truck', 'code': 'VLT'})
        cls.type_b = VType.create({'name': 'VL Van', 'code': 'VLV'})
        cls.group = cls.env['simply.fleet.vehicle.group'].create({'name': 'VL Group'})
        cls.Vehicle = cls.env['simply.fleet.vehicle']

    def _v(self, name, **kw):
        vals = {'name': name, 'vehicle_type_id': self.type_a.id, 'fuel_tank_capacity': '50'}
        vals.update(kw)
        return self.Vehicle.create(vals)

    def _ids(self, params):
        return [r['id'] for r in self.Vehicle.sf_vehicle_listing(dict(params, limit=500))['rows']]

    # --- contract -------------------------------------------------------
    def test_row_contract(self):
        v = self._v('VLX-Contract', brand='Tata', model='Ace', year=2020, license_number='MH-01',
                    chassis_number='CH1', fuel_type='diesel', primary_meter='hours',
                    group_id=self.group.id, initial_odometer=12.0,
                    custom_specs='[{"name":"A","value":"1"}]', asset_condition='good')
        res = self.Vehicle.sf_vehicle_listing({'keyword': 'VLX-Contract'})
        self.assertEqual(set(res), {'rows', 'total', 'kpi', 'can_manage'})
        self.assertEqual(set(res['kpi']), {'active_count', 'downtime_seconds'})
        row = res['rows'][0]
        for key in ('id', 'name', 'year', 'type_name', 'status', 'operational_status', 'brand', 'model',
                    'license_number', 'chassis_number', 'primary_meter', 'primary_meter_label',
                    'fuel_type_label', 'current_odometer', 'odometer_unit', 'group_name',
                    'custom_specs_display', 'document_count', 'asset_condition'):
            self.assertIn(key, row)
        self.assertEqual(row['id'], v.id)
        self.assertEqual((row['type_name'], row['status'], row['operational_status']),
                         ('VL Truck', 'Active', 'In Service'))
        self.assertEqual((row['primary_meter_label'], row['odometer_unit'], row['current_odometer']),
                         ('Hours', 'Hours', 12.0))
        self.assertEqual((row['group_name'], row['custom_specs_display'], row['fuel_type_label']),
                         ('VL Group', 'A: 1', 'Diesel'))

    def test_can_manage_admin(self):
        self.assertTrue(self.Vehicle.sf_vehicle_listing({'limit': 1})['can_manage'])

    # --- filters --------------------------------------------------------
    def test_keyword_escapes_wildcards(self):
        a = self._v('VLK_A1')
        b = self._v('VLKxA2')
        ids = self._ids({'keyword': 'VLK_A'})
        self.assertIn(a.id, ids)
        self.assertNotIn(b.id, ids)
        self.assertEqual(self._ids({'keyword': 'VLK%'}), [])

    def test_text_operators(self):
        a = self._v('VLT-A', brand='Tata')
        b = self._v('VLT-B', brand='Ashok')
        c = self._v('VLT-C')  # blank brand
        base = {'keyword': 'VLT-'}
        is_ids = self._ids(dict(base, filters={'make': {'op': 'is', 'value': 'tata'}}))
        self.assertEqual(is_ids, [a.id])
        not_ids = self._ids(dict(base, filters={'make': {'op': 'isnot', 'value': 'Tata'}}))
        self.assertEqual(sorted(not_ids), sorted([b.id, c.id]))  # blanks included
        con = self._ids(dict(base, filters={'make': {'op': 'contains', 'value': 'ata'}}))
        self.assertEqual(con, [a.id])
        self.assertEqual(self._ids(dict(base, filters={'make': {'op': 'contains', 'value': '_'}})), [])
        self.assertEqual(self._ids(dict(base, filters={'vehicle_type': {'op': 'is', 'value': 'VL Truck'}})).__len__(), 3)

    def test_status_filters(self):
        act = self._v('VLS-1')
        oos = self._v('VLS-2', state='maintenance')
        ina = self._v('VLS-3', state='inactive')
        arch = self._v('VLS-4')
        arch.active = False
        base = {'keyword': 'VLS-'}
        self.assertEqual(sorted(self._ids(dict(base, statuses=['active']))), sorted([act.id, oos.id]))
        self.assertEqual(sorted(self._ids(dict(base, statuses=['inactive']))), sorted([ina.id, arch.id]))
        self.assertEqual(self._ids(dict(base, statuses=['in_service'])), [act.id])
        self.assertEqual(self._ids(dict(base, statuses=['out_of_service'])), [oos.id])
        self.assertEqual(len(self._ids(dict(base, statuses=['active', 'inactive']))), 4)
        self.assertEqual(self._ids(dict(base, statuses=['inactive', 'out_of_service'])), [])
        self.assertEqual(self._ids(dict(base)).__len__(), 4)  # archived included

    def test_selection_odometer_group_spec_filters(self):
        a = self._v('VLF-1', fuel_type='diesel', primary_meter='km', asset_condition='poor',
                    initial_odometer=100.0, group_id=self.group.id, custom_specs='[{"name":"Axles","value":"3"}]')
        b = self._v('VLF-2', fuel_type='petrol', primary_meter='miles', asset_condition='good', initial_odometer=900.0)
        base = {'keyword': 'VLF-'}
        self.assertEqual(self._ids(dict(base, filters={'fuel_types': ['diesel', 'bogus']})), [a.id])
        self.assertEqual(self._ids(dict(base, filters={'primary_meters': ['miles']})), [b.id])
        self.assertEqual(self._ids(dict(base, filters={'asset_conditions': ['poor']})), [a.id])
        self.assertEqual(self._ids(dict(base, group_id=self.group.id)), [a.id])
        self.assertEqual(self._ids(dict(base, filters={'custom_specs': 'axles: 3'})), [a.id])
        for odo, expected in (({'op': 'gt', 'value': 500}, [b.id]), ({'op': 'lt', 'value': 500}, [a.id]),
                              ({'op': 'eq', 'value': 100}, [a.id]),
                              ({'op': 'between', 'from': 50, 'to': 1000}, [a.id, b.id])):
            self.assertEqual(sorted(self._ids(dict(base, filters={'odometer': odo}))), expected)

    def test_doc_details_filter(self):
        v = self._v('VLD-1')
        self._v('VLD-2')
        dname = self.env['simply.fleet.document.name'].create({'name': 'VL Insurance Policy'})
        self.env['simply.fleet.document'].create({
            'document_name_id': dname.id, 'vehicle_id': v.id, 'document_number': 'POL-9',
            'document_file': base64.b64encode(b'%PDF-1.4 x'),
        })
        self.assertEqual(self._ids({'keyword': 'VLD-', 'filters': {'doc_details': 'insurance'}}), [v.id])
        self.assertEqual(self._ids({'keyword': 'VLD-', 'filters': {'doc_details': 'pol-9'}}), [v.id])
        res = self.Vehicle.sf_vehicle_listing({'keyword': 'VLD-', 'order': {'key': 'name', 'dir': 'asc'}})
        self.assertEqual([r['document_count'] for r in res['rows']], [1, 0])

    # --- order / paging -------------------------------------------------
    def test_order_keys_all_work_and_desc(self):
        for i in range(3):
            self._v('VLO-%d' % i, year=2000 + i)
        for key in SF_VEHICLE_ORDER_KEYS:
            for direction in ('asc', 'desc'):
                res = self.Vehicle.sf_vehicle_listing({'keyword': 'VLO-', 'order': {'key': key, 'dir': direction}})
                self.assertEqual(res['total'], 3, key)
        names = [r['name'] for r in self.Vehicle.sf_vehicle_listing(
            {'keyword': 'VLO-', 'order': {'key': 'year', 'dir': 'desc'}})['rows']]
        self.assertEqual(names, ['VLO-2', 'VLO-1', 'VLO-0'])

    def test_unknown_order_key_falls_back(self):
        self._v('VLO2-B')
        self._v('VLO2-A')
        res = self.Vehicle.sf_vehicle_listing({'keyword': 'VLO2-', 'order': {'key': 'id; drop table', 'dir': 'x'}})
        self.assertEqual([r['name'] for r in res['rows']], ['VLO2-A', 'VLO2-B'])

    def test_id_tiebreak_and_paging(self):
        vs = [self._v('VLP-%d' % i, year=2020) for i in range(5)]
        p = {'keyword': 'VLP-', 'order': {'key': 'year', 'dir': 'asc'}, 'limit': 2}
        got = []
        for off in (0, 2, 4):
            res = self.Vehicle.sf_vehicle_listing(dict(p, offset=off))
            self.assertEqual(res['total'], 5)
            got += [r['id'] for r in res['rows']]
        self.assertEqual(got, [v.id for v in vs])

    # --- KPIs -----------------------------------------------------------
    def test_kpis(self):
        self._v('VLQ-1')
        self._v('VLQ-2', state='maintenance')
        self._v('VLQ-3', state='inactive')
        kpi = self.Vehicle.sf_vehicle_listing({'keyword': 'VLQ-'})['kpi']
        self.assertEqual(kpi['active_count'], 2)
        self.assertGreaterEqual(kpi['downtime_seconds'], 0)
        self.assertEqual(self.Vehicle.sf_vehicle_listing({'keyword': 'VLQ-', 'statuses': ['inactive']})['kpi']['active_count'], 0)

    def test_downtime_from_tracking(self):
        v = self._v('VLQ-T', state='maintenance')
        self.env.cr.execute("UPDATE simply_fleet_vehicle SET create_date = %s WHERE id = %s",
                            (datetime.now() - timedelta(hours=5), v.id))
        v.invalidate_recordset()
        msg = self.env['mail.message'].sudo().create({
            'model': 'simply.fleet.vehicle', 'res_id': v.id, 'message_type': 'notification'})
        field = self.env['ir.model.fields']._get('simply.fleet.vehicle', 'state')
        track = self.env['mail.tracking.value'].sudo().create({
            'mail_message_id': msg.id, 'field_id': field.id,
            'old_value_char': 'Active', 'new_value_char': 'In Maintenance'})
        self.env.cr.execute("UPDATE mail_tracking_value SET create_date = %s WHERE id = %s",
                            (datetime.now() - timedelta(hours=2), track.id))
        track.invalidate_recordset()
        seconds = self.Vehicle._sf_downtime_total(v)
        self.assertTrue(7000 <= seconds <= 7500, seconds)  # open period of ~2h

    def _track(self, vehicle, old, new, hours_ago):
        msg = self.env['mail.message'].sudo().create({
            'model': 'simply.fleet.vehicle', 'res_id': vehicle.id, 'message_type': 'notification'})
        field = self.env['ir.model.fields']._get('simply.fleet.vehicle', 'state')
        track = self.env['mail.tracking.value'].sudo().create({
            'mail_message_id': msg.id, 'field_id': field.id,
            'old_value_char': old, 'new_value_char': new})
        self.env.cr.execute("UPDATE mail_tracking_value SET create_date = %s WHERE id = %s",
                            (datetime.now() - timedelta(hours=hours_ago), track.id))
        track.invalidate_recordset()

    def test_downtime_tracking_matches_selection_keys(self):
        v = self._v('VLQ-K', state='maintenance')
        self.env.cr.execute("UPDATE simply_fleet_vehicle SET create_date = %s WHERE id = %s",
                            (datetime.now() - timedelta(hours=5), v.id))
        v.invalidate_recordset()
        self._track(v, 'active', 'maintenance', 2)  # raw keys instead of English labels
        self.assertTrue(7000 <= self.Vehicle._sf_downtime_total(v) <= 7500)

    def test_downtime_skips_archived_vehicles(self):
        v = self._v('VLQ-A', state='maintenance')
        self.env.cr.execute("UPDATE simply_fleet_vehicle SET create_date = %s WHERE id = %s",
                            (datetime.now() - timedelta(hours=5), v.id))
        v.invalidate_recordset()
        self._track(v, 'Active', 'In Maintenance', 2)
        v.active = False
        self.assertEqual(self.Vehicle.with_context(active_test=False)._sf_downtime_total(v), 0)
        res = self.Vehicle.sf_vehicle_listing({'keyword': 'VLQ-A'})
        self.assertEqual(res['kpi']['downtime_seconds'], 0)

    def test_status_and_operational_sort_match_display(self):
        a = self._v('VLRK-A', state='inactive')
        b = self._v('VLRK-B', state='maintenance')
        c = self._v('VLRK-C')
        d = self._v('VLRK-D')
        d.active = False
        for key in ('status', 'operational_status'):
            asc = self.Vehicle.sf_vehicle_listing({'keyword': 'VLRK-', 'order': {'key': key, 'dir': 'asc'}})['rows']
            self.assertEqual([r['id'] for r in asc][:2], [c.id, b.id], key)
            self.assertEqual({r['id'] for r in asc[2:]}, {a.id, d.id}, key)
            desc = self.Vehicle.sf_vehicle_listing({'keyword': 'VLRK-', 'order': {'key': key, 'dir': 'desc'}})['rows']
            self.assertEqual([r['id'] for r in desc][2:], [b.id, c.id], key)

    def test_doc_details_ignores_archived_documents(self):
        v = self._v('VLD-ARCH')
        dname = self.env['simply.fleet.document.name'].create({'name': 'VL Archived Permit'})
        doc = self.env['simply.fleet.document'].create({
            'document_name_id': dname.id, 'vehicle_id': v.id, 'document_file': base64.b64encode(b'%PDF-1.4 x')})
        self.assertEqual(self._ids({'keyword': 'VLD-ARCH', 'filters': {'doc_details': 'archived permit'}}), [v.id])
        doc.active = False
        self.assertEqual(self._ids({'keyword': 'VLD-ARCH', 'filters': {'doc_details': 'archived permit'}}), [])
        self.assertEqual(self.Vehicle.sf_vehicle_listing({'keyword': 'VLD-ARCH'})['rows'][0]['document_count'], 0)

    def test_input_guards(self):
        self._v('VLG-1')
        for bad in ([], 'x', 5, None):
            self.assertIn('rows', self.Vehicle.sf_vehicle_listing(bad))
        junk = {'keyword': ['a'], 'group_id': 'abc', 'statuses': [['x'], 5, 'active'],
                'filters': {'make': 'str', 'vehicle_type': [], 'fuel_types': 'diesel', 'primary_meters': [[1]],
                            'asset_conditions': {'a': 1}, 'custom_specs': ['x'], 'odometer': 'high'},
                'order': 'name', 'offset': 'a', 'limit': [1]}
        self.assertIn('rows', self.Vehicle.sf_vehicle_listing(junk))
        self.assertIn('rows', self.Vehicle.sf_vehicle_listing({'filters': [], 'order': ['name'], 'group_id': True}))
        self.assertIn('rows', self.Vehicle.sf_vehicle_listing({'order': {'key': ['x'], 'dir': None}}))
        self.assertIn('content_b64', self.Vehicle.sf_vehicle_export_csv('garbage'))
        self.assertEqual(self.Vehicle.sf_vehicle_export_pdf({'keyword': 'VLG-1'}, 'nonsense')['type'],
                         'ir.actions.report')

    def test_csv_row_cap(self):
        from ..models import sf_vehicle_listing as mod
        self._v('VLCAP-1')
        self._v('VLCAP-2')
        old = mod.CSV_ROW_CAP
        mod.CSV_ROW_CAP = 1
        try:
            with self.assertRaises(UserError):
                self.Vehicle.sf_vehicle_export_csv({'keyword': 'VLCAP-'})
        finally:
            mod.CSV_ROW_CAP = old

    def test_pdf_report_restricted_to_fleet_users(self):
        report = self.env.ref('simply_fleet.action_report_sf_vehicle_list')
        self.assertIn(self.env.ref('simply_fleet.group_simply_fleet_user'), report.groups_id)

    # --- export ---------------------------------------------------------
    def test_csv_export(self):
        self._v('VLE-1', brand='=cmd()', model='A,B "q"', year=2021, initial_odometer=1500.0)
        self._v('VLE-2', brand='Plain')
        res = self.Vehicle.sf_vehicle_export_csv({'keyword': 'VLE-', 'order': {'key': 'name', 'dir': 'asc'},
                                                  'limit': 1, 'offset': 1})
        self.assertTrue(res['filename'].endswith('.csv'))
        raw = base64.b64decode(res['content_b64'])
        self.assertTrue(raw.startswith(b'\xef\xbb\xbf'))
        import csv, io
        rows = list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))
        self.assertEqual(rows[0][:3], ['Vehicle', 'Year', 'Type'])
        self.assertEqual(len(rows[0]), 14)
        self.assertEqual(len(rows), 3)  # header + whole filtered set despite limit/offset
        self.assertEqual(rows[1][5], "'=cmd()")  # formula guard on Make
        self.assertEqual(rows[1][6], 'A,B "q"')
        self.assertEqual(rows[1][11], '1500 Km')

    def test_pdf_action_and_render(self):
        self._v('VLR-1')
        action = self.Vehicle.sf_vehicle_export_pdf({'keyword': 'VLR-'}, ['year', 'bogus', 'status'])
        self.assertEqual(action['type'], 'ir.actions.report')
        self.assertEqual(action['report_name'], 'simply_fleet.report_sf_vehicle_list')
        self.assertEqual(action['data']['column_keys'], ['vehicle', 'year', 'status'])
        html, _fmt = self.env['ir.actions.report']._render_qweb_html(
            'simply_fleet.report_sf_vehicle_list', [], data=action['data'])
        self.assertIn(b'VLR-1', html)
        self.assertNotIn(b'Operational Status', html)

    def test_pdf_no_rows_raises(self):
        with self.assertRaises(UserError):
            self.Vehicle.sf_vehicle_export_pdf({'keyword': 'zz-no-such-vehicle'})

    def test_pdf_cap(self):
        from ..models import sf_vehicle_listing as mod
        self._v('VLC-1')
        self._v('VLC-2')
        old = mod.PDF_ROW_CAP
        mod.PDF_ROW_CAP = 1
        try:
            vals = self.env['report.simply_fleet.report_sf_vehicle_list']._get_report_values(
                [], {'params': {'keyword': 'VLC-'}})
        finally:
            mod.PDF_ROW_CAP = old
        self.assertEqual((len(vals['lines']), vals['total'], vals['truncated']), (1, 2, True))
