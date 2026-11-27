import base64
import importlib.util
import json
import os
from datetime import date, datetime, timedelta
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests.common import TransactionCase, tagged

TODAY = date(2026, 11, 16)
NOW = datetime(2026, 11, 16, 12, 0, 0)
USER_GROUP = 'simply_fleet.group_simply_fleet_user'
MANAGER_GROUP = 'simply_fleet.group_simply_fleet_manager'


@tagged('post_install', '-at_install')
class TestAiInsights(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        env = cls.env
        # Neutralise pre-existing company data so counts are deterministic. This is
        # rolled back with the transaction.
        env.cr.execute("UPDATE simply_fleet_vehicle SET active = false")
        env.cr.execute("UPDATE simply_vehicle_work_order SET state = 'cancelled'")
        env.cr.execute("DELETE FROM simply_fleet_ai_insight")
        env.invalidate_all()

        cls.Insight = env['simply.fleet.ai.insight']
        cls.settings = cls.Insight._get_settings()
        cls.settings.write({'is_active': True, 'frequency': 'weekly', 'last_run_at': False,
                            'paused_by_id': False, 'paused_at': False})
        cls.vtype = env['simply.fleet.vehicle.type'].create({'name': 'ZZ AI Type', 'code': 'ZZAI'})
        cls.expense_task = env['simply.fleet.expense.task'].create({'name': 'ZZ Insurance'})
        cls.service_task = env['simply.fleet.service.task'].create({'name': 'ZZ Oil change'})
        cls.doc_name = env['simply.fleet.document.name'].create({'name': 'ZZ Permit'})
        cls.location = env.ref('stock.stock_location_stock')
        cls.fleet_user = cls._make_user('zz_ai_user', USER_GROUP)
        cls.fleet_manager = cls._make_user('zz_ai_manager', MANAGER_GROUP)

    @classmethod
    def _make_user(cls, login, group_xmlid):
        return cls.env['res.users'].with_context(no_reset_password=True).create({
            'name': login, 'login': login, 'email': f'{login}@example.com',
            'groups_id': [(6, 0, [cls.env.ref('base.group_user').id, cls.env.ref(group_xmlid).id])],
        })

    # ---------------------------------------------------------------- helpers
    def _vehicle(self, name='ZZ TRUCK', **kw):
        vals = {'name': name, 'vehicle_type_id': self.vtype.id, 'fuel_tank_capacity': '100'}
        vals.update(kw)
        return self.env['simply.fleet.vehicle'].create(vals)

    def _wo(self, vehicle, age, state='draft'):
        return self.env['simply.vehicle.work.order'].create({
            'vehicle_id': vehicle.id, 'location_id': self.location.id,
            'date': TODAY - timedelta(days=age), 'state': state,
        })

    def _renewal(self, vehicle, overdue, recurring=True, interval=30, **kw):
        vals = {'vehicle_id': vehicle.id, 'task_id': self.expense_task.id,
                'due_date': TODAY - timedelta(days=overdue),
                'is_recurring': recurring, 'recurring_interval_days': interval}
        vals.update(kw)
        return self.env['simply.fleet.vehicle.renewal'].create(vals)

    def _reminder(self, vehicle, overdue, recurring=True, interval=30, **kw):
        vals = {'vehicle_id': vehicle.id, 'task_id': self.service_task.id,
                'due_date': TODAY - timedelta(days=overdue),
                'is_recurring': recurring, 'recurring_interval_days': interval}
        vals.update(kw)
        return self.env['simply.fleet.maintenance.reminder'].create(vals)

    def _document(self, vehicle, overdue, name=None, **kw):
        vals = {'vehicle_id': vehicle.id, 'document_name_id': (name or self.doc_name).id,
                'expiry_date': TODAY - timedelta(days=overdue),
                'document_file': base64.b64encode(b'%PDF-1.4 x')}
        vals.update(kw)
        return self.env['simply.fleet.document'].create(vals)

    def _run(self):
        self.Insight._run_insights(today=TODAY, now=NOW)

    def _row(self, check_id):
        return self.Insight.search([('check_id', '=', check_id)])

    def _dashboard(self, user=None):
        env = self.env if user is None else self.env(user=user)
        return env['simply.fleet.dashboard']

    # ---------------------------------------------------------------- WO-02
    def test_wo02_boundary_13_vs_14_days(self):
        v = self._vehicle()
        self._wo(v, 13)
        self._run()
        self.assertFalse(self._row('WO-02'))
        wo14 = self._wo(v, 14)
        self._run()
        row = self._row('WO-02')
        self.assertEqual(len(row), 1)
        self.assertEqual(row.severity, 'critical')
        self.assertEqual(row.module, 'work_orders')
        self.assertEqual(len(row.supporting_data['rows']), 1)
        self.assertEqual(row.supporting_data['rows'][0]['days_open'], 14)
        self.assertEqual(row.supporting_data['rows'][0]['wo_number'], wo14.name)
        self.assertIn('ZZ TRUCK', row.narrative)

    def test_wo02_done_and_cancelled_excluded_open_states_included(self):
        v = self._vehicle()
        self._wo(v, 30, state='done')
        self._wo(v, 30, state='cancelled')
        self._run()
        self.assertFalse(self._row('WO-02'))
        for state in ('confirmed', 'in_progress', 'paused'):
            self._wo(v, 20, state=state)
        self._run()
        self.assertEqual(len(self._row('WO-02').supporting_data['rows']), 3)

    def test_wo02_sorted_oldest_first(self):
        v = self._vehicle()
        self._wo(v, 15)
        self._wo(v, 40)
        self._run()
        days = [r['days_open'] for r in self._row('WO-02').supporting_data['rows']]
        self.assertEqual(days, [40, 15])

    # ---------------------------------------------------------------- RM-01
    def test_rm01_renewal_interval_minus_one_vs_interval(self):
        v = self._vehicle()
        self._renewal(v, 29, interval=30)
        self._run()
        self.assertEqual(len(self._row('RM-01')), 1)
        self.assertFalse(self._row('RM-04'))
        self._renewal(self._vehicle('ZZ TRUCK 2'), 30, interval=30)
        self._run()
        rm01 = self._row('RM-01')
        self.assertEqual(len(rm01.supporting_data['rows']), 1)  # still only the 29-day one
        self.assertEqual(rm01.supporting_data['rows'][0]['days_overdue'], 29)
        self.assertTrue(self._row('RM-04'))

    def test_rm01_renewal_at_interval_moves_to_rm04_only(self):
        self._renewal(self._vehicle(), 30, interval=30)
        self._run()
        self.assertFalse(self._row('RM-01'))
        self.assertTrue(self._row('RM-04'))

    def test_rm01_ninety_percent_suffix(self):
        v = self._vehicle()
        self._renewal(v, 89, interval=100)
        self._run()
        self.assertNotIn('nearly a full cycle overdue', self._row('RM-01').narrative)
        self._renewal(self._vehicle('ZZ TRUCK 2'), 90, interval=100)
        self._run()
        narrative = self._row('RM-01').narrative
        self.assertEqual(narrative.count('nearly a full cycle overdue'), 1)

    def test_rm01_document_364_vs_365(self):
        self._document(self._vehicle(), 364)
        self._run()
        self.assertEqual(len(self._row('RM-01')), 1)
        self.assertFalse(self._row('RM-04'))
        self.env['simply.fleet.document'].search([]).unlink()
        self._document(self._vehicle('ZZ TRUCK 2'), 365)
        self._run()
        self.assertFalse(self._row('RM-01'))
        self.assertTrue(self._row('RM-04'))

    def test_superseded_document_ignored(self):
        v = self._vehicle()
        self._document(v, 100)  # old, expired
        self._document(v, -200)  # newer, valid, same vehicle + document name
        self._run()
        self.assertFalse(self._row('RM-01'))
        self.assertFalse(self._row('RM-04'))

    def test_document_for_other_doc_name_not_superseded(self):
        v = self._vehicle()
        other = self.env['simply.fleet.document.name'].create({'name': 'ZZ Other'})
        self._document(v, 100)
        self._document(v, -200, name=other)
        self._run()
        self.assertTrue(self._row('RM-01'))

    # ---------------------------------------------------------------- RM-02
    def test_rm02_vs_rm04_boundary(self):
        v = self._vehicle()
        self._reminder(v, 29, interval=30)
        self._run()
        self.assertEqual(len(self._row('RM-02')), 1)
        self.assertEqual(self._row('RM-02').action_xmlid,
                         'simply_fleet.action_sf_maintenance_reminders_client')
        self.assertFalse(self._row('RM-04'))
        self.env['simply.fleet.maintenance.reminder'].search([]).unlink()
        self._reminder(v, 30, interval=30)
        self._run()
        self.assertFalse(self._row('RM-02'))
        self.assertTrue(self._row('RM-04'))

    def test_rm02_due_today_not_overdue(self):
        self._reminder(self._vehicle(), 0, interval=30)
        self._run()
        self.assertFalse(self._row('RM-02'))
        self.assertFalse(self._row('RM-04'))

    # ---------------------------------------------------------------- RM-04
    def test_rm04_counts_one_off_and_parts(self):
        v = self._vehicle()
        self._reminder(v, 1, recurring=False, interval=0)
        self._renewal(v, 500, recurring=False, interval=0)
        self._reminder(v, 60, interval=30)
        self._run()
        row = self._row('RM-04')
        self.assertEqual(len(row), 1)
        counts = {r['category']: r['count'] for r in row.supporting_data['rows']}
        self.assertEqual(counts['Past-due one-off reminders'], 2)
        self.assertEqual(counts['Maintenance reminders past a full cycle'], 1)
        self.assertNotIn('Vehicle renewals past a full cycle', counts)  # zero part omitted
        self.assertIn('since', row.narrative)
        self.assertIn('3 reminders', row.title)

    def test_rm04_since_month_from_oldest_due_date(self):
        self._reminder(self._vehicle(), 60, interval=30)  # 2026-09-17
        self._run()
        self.assertIn('since September 2026', self._row('RM-04').narrative)

    # ------------------------------------------------------- ignored records
    def test_archived_records_ignored(self):
        v = self._vehicle()
        self._reminder(v, 10, active=False)
        self._renewal(v, 10, active=False)
        self._reminder(v, 100, active=False)
        self._document(v, 100, active=False)
        self._run()
        for cid in ('RM-01', 'RM-02', 'RM-04'):
            self.assertFalse(self._row(cid), cid)

    def test_no_due_date_ignored(self):
        v = self._vehicle()
        self._reminder(v, 10, due_date=False)
        self._renewal(v, 10, due_date=False)
        self._run()
        for cid in ('RM-01', 'RM-02', 'RM-04'):
            self.assertFalse(self._row(cid), cid)

    def test_recurring_interval_zero_or_negative_ignored(self):
        v = self._vehicle()
        for interval in (0, -5):
            self._reminder(v, 50, interval=interval)
            self._renewal(v, 50, interval=interval)
        self._run()
        for cid in ('RM-01', 'RM-02', 'RM-04'):
            self.assertFalse(self._row(cid), cid)

    def test_archived_vehicle_ignored(self):
        v = self._vehicle()
        self._reminder(v, 10)
        self._renewal(v, 10)
        self._reminder(v, 100)
        self._document(v, 10)
        v.active = False
        self._run()
        for cid in ('RM-01', 'RM-02', 'RM-04'):
            self.assertFalse(self._row(cid), cid)

    def test_inactive_state_vehicle_ignored(self):
        v = self._vehicle()
        self._reminder(v, 10)
        self._renewal(v, 10)
        self._reminder(v, 100)
        v.state = 'inactive'
        self._run()
        for cid in ('RM-01', 'RM-02', 'RM-04'):
            self.assertFalse(self._row(cid), cid)

    # ---------------------------------------------------------------- ODO-01
    def test_odo01_never_read_vehicle_reported(self):
        self._vehicle('ZZ NOREAD')
        self._run()
        row = self._row('ODO-01')
        self.assertEqual(len(row), 1)
        self.assertEqual(row.module, 'data_health')
        self.assertEqual(row.supporting_data['rows'], [{'vehicle_name': 'ZZ NOREAD', 'last_reading': None}])
        self.assertIn('**1 of 1 active vehicle** has no odometer reading in over 90 days.', row.narrative)

    def test_odo01_recent_reading_not_stale_old_reading_stale(self):
        v_recent = self._vehicle('ZZ RECENT')
        v_old = self._vehicle('ZZ OLD')
        FuelLog = self.env['simply.fleet.fuel.log']
        base = {'currency_id': self.env.company.currency_id.id, 'fill_type': 'full',
                'fuel_type': 'diesel', 'station_type': 'petrol_pump', 'liters': 10.0,
                'price_per_liter': 1.0, 'odometer': 100.0}
        FuelLog.create(dict(base, vehicle_id=v_recent.id, datetime=NOW - timedelta(days=89)))
        FuelLog.create(dict(base, vehicle_id=v_old.id, datetime=NOW - timedelta(days=91)))
        self._run()
        rows = self._row('ODO-01').supporting_data['rows']
        self.assertEqual([r['vehicle_name'] for r in rows], ['ZZ OLD'])
        self.assertEqual(rows[0]['last_reading'], (NOW - timedelta(days=91)).date().isoformat())

    # ------------------------------------------------------------ runner
    def test_zero_data_produces_no_rows_and_sets_last_run(self):
        self._run()
        self.assertFalse(self.Insight.search([]))
        self.assertEqual(self.settings.last_run_at, NOW)

    def test_rerun_keeps_first_seen_updates_last_seen(self):
        self._wo(self._vehicle(), 20)
        self._run()
        row = self._row('WO-02')
        first = row.first_seen_at
        self.assertEqual(first, NOW)
        later = NOW + timedelta(days=3)
        self.Insight._run_insights(today=TODAY + timedelta(days=3), now=later)
        row2 = self._row('WO-02')
        self.assertEqual(row2.id, row.id)
        self.assertEqual(row2.first_seen_at, first)
        self.assertEqual(row2.last_seen_at, later)
        self.assertEqual(row2.supporting_data['rows'][0]['days_open'], 23)
        self.assertEqual(len(self._row('WO-02')), 1)

    def test_vanished_finding_deleted(self):
        wo = self._wo(self._vehicle(), 20)
        self._run()
        self.assertTrue(self._row('WO-02'))
        wo.state = 'done'
        self._run()
        self.assertFalse(self._row('WO-02'))

    def test_failing_check_isolated(self):
        v = self._vehicle()
        self._wo(v, 20)
        self._reminder(v, 10)
        self._run()
        self.assertTrue(self._row('RM-02'))
        self.settings.last_run_at = False
        def boom(this, today, now):
            raise RuntimeError('boom')

        # plain function, not a Mock: Odoo's unlink scans class attributes for `_ondelete`
        with patch.object(type(self.Insight), '_check_rm_02', boom):
            with self.assertLogs('odoo.addons.simply_fleet_dashboard.models.ai_insight', 'ERROR'):
                self._run()
        self.assertFalse(self._row('RM-02'), 'old finding of the failed check is removed')
        self.assertTrue(self._row('WO-02'), 'other checks still run')
        self.assertEqual(self.settings.last_run_at, NOW)

    # ---------------------------------------------------------------- _is_due
    def _due(self, last_run_at, today=TODAY):
        self.settings.last_run_at = last_run_at
        return self.Insight._is_due(today=today, now=datetime.combine(today, NOW.time()))

    def test_is_due_never_run(self):
        self.assertTrue(self._due(False))

    def test_is_due_daily(self):
        self.settings.frequency = 'daily'
        self.assertFalse(self._due(NOW))
        self.assertTrue(self._due(NOW - timedelta(days=1)))

    def test_is_due_weekly(self):
        self.settings.frequency = 'weekly'
        self.assertFalse(self._due(NOW - timedelta(days=6)))
        self.assertTrue(self._due(NOW - timedelta(days=7)))

    def test_is_due_monthly(self):
        self.settings.frequency = 'monthly'
        self.assertFalse(self._due(datetime(2026, 10, 17, 12)))
        self.assertTrue(self._due(datetime(2026, 10, 16, 12)))

    def test_is_due_monthly_month_end(self):
        self.settings.frequency = 'monthly'
        last = datetime(2027, 1, 31, 12)
        self.assertFalse(self._due(last, today=date(2027, 2, 27)))
        self.assertTrue(self._due(last, today=date(2027, 2, 28)))

    def test_is_due_paused_false(self):
        self.settings.is_active = False
        self.assertFalse(self._due(False))
        self.assertFalse(self._due(NOW - timedelta(days=400)))

    def test_cron_paused_does_not_change_last_run_at(self):
        old = datetime(2026, 1, 1, 12)
        self.settings.write({'is_active': False, 'last_run_at': old})
        self.Insight._cron_run_insights()
        self.assertEqual(self.settings.last_run_at, old)

    def test_cron_not_due_does_not_run(self):
        self.settings.write({'frequency': 'monthly', 'last_run_at': fields.Datetime.now()})
        before = self.settings.last_run_at
        self.Insight._cron_run_insights()
        self.assertEqual(self.settings.last_run_at, before)

    def test_cron_due_runs(self):
        self.settings.last_run_at = False
        self.Insight._cron_run_insights()
        self.assertTrue(self.settings.last_run_at)

    # ------------------------------------------------------- settings API
    def test_save_settings_plain_user_raises_and_changes_nothing(self):
        before = self.settings.read(['is_active', 'frequency', 'paused_by_id', 'paused_at',
                                     'last_updated_at'])
        with self.assertRaises(UserError) as cm:
            self._dashboard(self.fleet_user).save_insight_settings(False, 'daily')
        self.assertEqual(cm.exception.args[0], 'Only Fleet Managers can change AI Insights settings.')
        self.settings.invalidate_recordset()
        self.assertEqual(before, self.settings.read(
            ['is_active', 'frequency', 'paused_by_id', 'paused_at', 'last_updated_at']))

    def test_save_settings_manager_pause_and_resume(self):
        dash = self._dashboard(self.fleet_manager)
        res = dash.save_insight_settings(False, 'daily')
        self.assertFalse(self.settings.is_active)
        self.assertEqual(self.settings.frequency, 'daily')
        self.assertEqual(self.settings.paused_by_id, self.fleet_manager)
        self.assertTrue(self.settings.paused_at)
        self.assertTrue(self.settings.last_updated_at)
        self.assertEqual(res['paused_by_name'], self.fleet_manager.name)
        self.assertFalse(res['is_active'])
        paused_at = self.settings.paused_at
        # staying paused keeps who/when
        dash.save_insight_settings(False, 'monthly')
        self.assertEqual(self.settings.paused_by_id, self.fleet_manager)
        self.assertEqual(self.settings.paused_at, paused_at)
        self.assertEqual(self.settings.frequency, 'monthly')
        # resume clears
        res = dash.save_insight_settings(True, 'monthly')
        self.assertTrue(self.settings.is_active)
        self.assertFalse(self.settings.paused_by_id)
        self.assertFalse(self.settings.paused_at)
        self.assertEqual(res['paused_by_name'], '')

    def test_save_settings_invalid_frequency_keeps_stored(self):
        self.settings.frequency = 'monthly'
        dash = self._dashboard(self.fleet_manager)
        for bad in ('hourly', '', None, False):
            dash.save_insight_settings(True, bad)
            self.assertEqual(self.settings.frequency, 'monthly')

    def test_save_settings_does_not_run_checks(self):
        self._wo(self._vehicle(), 20)
        self._dashboard(self.fleet_manager).save_insight_settings(True, 'daily')
        self.assertFalse(self.Insight.search([]))
        self.assertFalse(self.settings.last_run_at)

    def test_get_insights_panel_no_write_and_keys(self):
        self._wo(self._vehicle(), 20)
        self._run()
        self.env.flush_all()
        self.env.cr.execute('SELECT write_date FROM simply_fleet_ai_insight_settings WHERE id=%s',
                            [self.settings.id])
        before = self.env.cr.fetchone()
        self.env.cr.execute('SELECT write_date FROM simply_fleet_ai_insight WHERE check_id=%s', ['WO-02'])
        before_row = self.env.cr.fetchone()
        panel = self._dashboard(self.fleet_user).get_insights_panel()
        self.env.flush_all()
        self.env.cr.execute('SELECT write_date FROM simply_fleet_ai_insight_settings WHERE id=%s',
                            [self.settings.id])
        self.assertEqual(before, self.env.cr.fetchone())
        self.env.cr.execute('SELECT write_date FROM simply_fleet_ai_insight WHERE check_id=%s', ['WO-02'])
        self.assertEqual(before_row, self.env.cr.fetchone())
        self.assertEqual(set(panel), {'settings', 'currency', 'insights'})
        self.assertEqual(set(panel['settings']), {
            'is_active', 'frequency', 'has_run', 'last_run_days', 'paused_by_name',
            'paused_at_label', 'can_manage', 'current_user_name', 'today_label'})
        self.assertEqual(set(panel['currency']), {'symbol', 'position'})
        self.assertEqual([i['check_id'] for i in panel['insights']].count('WO-02'), 1)
        panel_row = [i for i in panel['insights'] if i['check_id'] == 'WO-02'][0]
        self.assertEqual(set(panel_row), {
            'id', 'check_id', 'module', 'severity', 'title', 'narrative',
            'supporting_data', 'action'})
        self.assertFalse(panel['settings']['can_manage'])
        self.assertTrue(panel['settings']['has_run'])
        self.assertEqual(panel['settings']['current_user_name'], self.fleet_user.name)

    def test_get_insights_panel_never_run(self):
        panel = self._dashboard(self.fleet_manager).get_insights_panel()
        self.assertFalse(panel['settings']['has_run'])
        self.assertIsNone(panel['settings']['last_run_days'])
        self.assertTrue(panel['settings']['can_manage'])
        self.assertEqual(panel['insights'], [])

    def test_panel_user_sees_company_wide_findings(self):
        """Findings are computed company-wide, even for a User limited by record rules."""
        self._wo(self._vehicle(), 20)
        self.Insight.with_user(self.fleet_user)._run_insights(today=TODAY, now=NOW)
        self.assertTrue(self._row('WO-02'))

    # ------------------------------------------------------------------ ACL
    def test_fleet_user_cannot_write_or_unlink_insight_rows(self):
        self._wo(self._vehicle(), 20)
        self._run()
        row = self._row('WO-02').with_user(self.fleet_user)
        self.assertTrue(row.title)  # read allowed
        with self.assertRaises(AccessError):
            row.write({'title': 'hacked'})
        with self.assertRaises(AccessError):
            row.unlink()
        with self.assertRaises(AccessError):
            self.Insight.with_user(self.fleet_user).create({
                'check_id': 'X', 'module': 'm', 'severity': 'info'})

    def test_fleet_user_cannot_write_settings(self):
        with self.assertRaises(AccessError):
            self.settings.with_user(self.fleet_user).write({'frequency': 'daily'})

    def test_mark_intro_seen_as_plain_user(self):
        self.assertFalse(self.fleet_user.sf_ai_intro_seen)
        self.assertTrue(self._dashboard(self.fleet_user).mark_insights_intro_seen())
        self.assertTrue(self.fleet_user.sf_ai_intro_seen)
        self.assertFalse(self.fleet_manager.sf_ai_intro_seen)

    def test_intro_state(self):
        dash = self._dashboard(self.fleet_user)
        self.assertFalse(dash.get_insights_intro_state()['show'])  # never run
        self.settings.last_run_at = NOW
        state = dash.get_insights_intro_state()
        self.assertTrue(state['show'])
        self.assertEqual(state['frequency'], 'weekly')
        self.assertFalse(state['can_manage'])
        dash.mark_insights_intro_seen()
        self.assertFalse(dash.get_insights_intro_state()['show'])

    # ------------------------------------------------------------ migration
    def _load_migration(self):
        path = os.path.join(os.path.dirname(os.path.dirname(__file__)),
                            'migrations', '17.0.2.1.0', 'post-migrate.py')
        spec = importlib.util.spec_from_file_location('sf_dash_post_migrate', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_migration_moves_legacy_param_and_is_idempotent(self):
        mig = self._load_migration()
        params = self.env['ir.config_parameter'].sudo()
        params.set_param(mig.PARAM_KEY, json.dumps(
            {'enabled': False, 'frequency': 'monthly', 'last_run': '2020-01-01'}))
        mig.migrate(self.env.cr, '17.0.2.0.0')
        self.settings.invalidate_recordset()
        self.assertFalse(self.settings.is_active)
        self.assertEqual(self.settings.frequency, 'monthly')
        self.assertTrue(self.settings.paused_at)
        self.assertFalse(self.settings.last_run_at, 'legacy last_run is ignored')
        self.assertFalse(params.get_param(mig.PARAM_KEY))
        snapshot = self.settings.read(['is_active', 'frequency', 'paused_at', 'last_run_at'])
        mig.migrate(self.env.cr, '17.0.2.0.0')  # second run is a no-op
        self.settings.invalidate_recordset()
        self.assertEqual(snapshot, self.settings.read(
            ['is_active', 'frequency', 'paused_at', 'last_run_at']))

    def test_migration_bad_json_and_bad_frequency_tolerated(self):
        mig = self._load_migration()
        params = self.env['ir.config_parameter'].sudo()
        self.settings.frequency = 'daily'
        params.set_param(mig.PARAM_KEY, '{not json')
        mig.migrate(self.env.cr, '17.0.2.0.0')
        self.assertFalse(params.get_param(mig.PARAM_KEY))
        self.assertTrue(self.settings.is_active)
        params.set_param(mig.PARAM_KEY, json.dumps({'enabled': True, 'frequency': 'hourly'}))
        mig.migrate(self.env.cr, '17.0.2.0.0')
        self.assertEqual(self.settings.frequency, 'daily')

    def test_migration_without_legacy_param_is_noop(self):
        mig = self._load_migration()
        self.settings.frequency = 'daily'
        mig.migrate(self.env.cr, '17.0.2.0.0')
        self.assertEqual(self.settings.frequency, 'daily')
        self.assertTrue(self.settings.is_active)

    # ------------------------------------------------------------ fix round
    def test_fleet_manager_cannot_write_settings_directly(self):
        with self.assertRaises(AccessError):
            self.settings.with_user(self.fleet_manager).write({'frequency': 'daily'})

    def test_missing_settings_record_self_heals_on_cron(self):
        self.env.ref('simply_fleet_dashboard.ai_insight_settings_main').unlink()
        self.assertFalse(self.Insight._get_settings())
        self.Insight._cron_run_insights()
        settings = self.Insight._get_settings()
        self.assertTrue(settings)
        self.assertTrue(settings.last_run_at)

    def test_missing_settings_record_recreated_by_manager_save(self):
        self.env.ref('simply_fleet_dashboard.ai_insight_settings_main').unlink()
        res = self._dashboard(self.fleet_manager).save_insight_settings(False, 'daily')
        self.assertFalse(res['is_active'])
        settings = self.Insight._get_settings()
        self.assertEqual(settings.frequency, 'daily')
        self.assertFalse(settings.is_active)

    def test_asterisks_and_newlines_stripped_from_narrative_names(self):
        v = self._vehicle('ZZ **BOLD**\nTRUCK')
        self._wo(v, 20)
        self._run()
        narrative = self._row('WO-02').narrative
        self.assertIn('**ZZ BOLD TRUCK**', narrative)
        self.assertNotIn('\nTRUCK', narrative)

    def test_migration_enabled_parsed_strictly(self):
        mig = self._load_migration()
        params = self.env['ir.config_parameter'].sudo()
        for raw in (False, 0, 'false', '0', 'no'):
            self.settings.is_active = True
            params.set_param(mig.PARAM_KEY, json.dumps({'enabled': raw}))
            mig.migrate(self.env.cr, '17.0.2.0.0')
            self.settings.invalidate_recordset()
            self.assertFalse(self.settings.is_active, repr(raw))
        for raw in (True, 1, 'true'):
            self.settings.is_active = False
            params.set_param(mig.PARAM_KEY, json.dumps({'enabled': raw}))
            mig.migrate(self.env.cr, '17.0.2.0.0')
            self.settings.invalidate_recordset()
            self.assertTrue(self.settings.is_active, repr(raw))

    def test_document_superseded_by_newer_document_without_expiry(self):
        v = self._vehicle()
        self._document(v, 100)
        self._document(v, 0, expiry_date=False)
        self._run()
        self.assertFalse(self._row('RM-01'))
        self.assertFalse(self._row('RM-04'))

    def test_supporting_rows_capped_at_200_but_counts_use_full_total(self):
        self.env.cr.execute("UPDATE simply_fleet_vehicle SET active = false")
        v = self._vehicle()
        for _i in range(205):
            self._wo(v, 20)
        for i in range(205):
            self._vehicle(f'ZZ NOREAD {i}')
        self._run()
        wo = self._row('WO-02')
        self.assertEqual(len(wo.supporting_data['rows']), 200)
        self.assertIn('205 work orders', wo.title)
        odo = self._row('ODO-01')
        self.assertEqual(len(odo.supporting_data['rows']), 200)
        self.assertIn('206 vehicles', odo.title)
        self.assertIn('**206 of 206 active vehicles**', odo.narrative)

    def test_rm04_wording_agrees_for_one_and_many(self):
        v = self._vehicle()
        self._reminder(v, 60, interval=30)
        self._run()
        one = self._row('RM-04').narrative
        self.assertIn('**1 maintenance reminder** is more than a full cycle past due, untouched since', one)
        self.assertIn('Archiving or rescheduling it would', one)
        self._reminder(v, 70, interval=30)
        self._run()
        many = self._row('RM-04').narrative
        self.assertIn('**2 maintenance reminders** are more than a full cycle past due, the longest untouched since', many)
        self.assertIn('Archiving or rescheduling them would', many)
