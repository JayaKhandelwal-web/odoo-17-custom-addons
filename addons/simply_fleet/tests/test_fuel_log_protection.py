from datetime import datetime

from odoo.exceptions import AccessError
from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestFuelLogProtection(TransactionCase):
    """Fill-ups: only managers change them, only an Administrator deletes them or their files,
    and every change is kept in a history nobody can delete."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        Users = cls.env['res.users'].with_context(no_reset_password=True)
        g_user = cls.env.ref('simply_fleet.group_simply_fleet_user')
        g_mgr = cls.env.ref('simply_fleet.group_simply_fleet_manager')
        g_sys = cls.env.ref('base.group_system')
        cls.u_user = Users.create({'name': 'FP User', 'login': 'fp_user', 'groups_id': [(6, 0, [g_user.id])]})
        cls.u_mgr = Users.create({'name': 'FP Manager', 'login': 'fp_mgr', 'groups_id': [(6, 0, [g_mgr.id])]})
        cls.u_admin = Users.create({'name': 'FP Admin', 'login': 'fp_admin',
                                    'groups_id': [(6, 0, [g_mgr.id, g_sys.id])]})
        vtype = cls.env['simply.fleet.vehicle.type'].create({'name': 'FP Type', 'code': 'FPT'})
        cls.vehicle = cls.env['simply.fleet.vehicle'].create(
            {'name': 'FP-9001', 'vehicle_type_id': vtype.id, 'fuel_tank_capacity': '50'})
        cls.driver = cls.env['hr.employee'].create({'name': 'FP Driver'})
        cls.Log = cls.env['simply.fleet.fuel.log']
        cls.file_model = cls.env['ir.attachment']

    def _log(self, user=None):
        Log = self.Log.with_user(user) if user else self.Log
        rec = Log.create({
            'vehicle_id': self.vehicle.id, 'liters': 10.0, 'price_per_liter': 100.0,
            'station_type': 'petrol_pump', 'fuel_type': 'petrol', 'odometer': 1000.0,
            'datetime': datetime(2026, 1, 1, 10, 0, 0),
            'driver_id': self.driver.id, 'vehicle_driver_id': self.driver.id,
        })
        # Like production, where the entry is saved in one request and edited in a later one.
        self.env.cr.precommit.run()
        return rec

    def _file(self, log, name='bill.png'):
        att = self.file_model.create({'name': name, 'datas': 'aGVsbG8=', 'res_model': log._name, 'res_id': log.id})
        log.write({'attachment_ids': [(4, att.id)]})
        return att

    # --- who may edit -------------------------------------------------
    def test_user_can_create_but_not_edit(self):
        log = self._log(self.u_user)
        self.assertTrue(log.exists())
        with self.assertRaises(AccessError):
            log.with_user(self.u_user).write({'notes': 'sneaky'})

    def test_forged_context_does_not_let_a_user_edit(self):
        log = self._log()
        with self.assertRaises(AccessError):
            log.with_user(self.u_user).with_context(fuel_log_creating=True).write({'liters': 99.0})

    def test_manager_can_edit_and_the_change_is_recorded(self):
        log = self._log()
        log.with_user(self.u_mgr).write({'notes': 'checked with driver', 'octane': '91'})
        self.env.cr.precommit.run()  # tracking messages are posted just before commit
        tracked = self.env['mail.message'].search([
            ('model', '=', log._name), ('res_id', '=', log.id), ('tracking_value_ids', '!=', False)])
        names = set(tracked.tracking_value_ids.mapped('field_id.name'))
        self.assertIn('notes', names)
        self.assertIn('octane', names)

    # --- nobody deletes (for now) ----------------------------------------
    def test_nobody_can_delete_an_entry_not_even_admin(self):
        log = self._log()
        for user in (self.u_user, self.u_mgr, self.u_admin):
            with self.assertRaises(AccessError, msg=user.name):
                log.with_user(user).unlink()
        # not even internal code running as superuser (e.g. deleting a whole vehicle)
        with self.assertRaises(AccessError):
            log.sudo().unlink()
        self.assertTrue(log.exists())

    def test_deleting_nothing_is_still_fine(self):
        """Code that deletes "whatever matches" must not fail when nothing matches."""
        self.Log.with_user(self.u_mgr).search([('id', '=', 0)]).unlink()

    # --- files ---------------------------------------------------------
    def test_files_cannot_be_removed_or_deleted_by_anyone(self):
        log = self._log()
        att = self._file(log)
        for user in (self.u_mgr, self.u_admin):
            with self.assertRaises(AccessError, msg=user.name):
                log.with_user(user).write({'attachment_ids': [(3, att.id)]})
            with self.assertRaises(AccessError, msg=user.name):
                log.with_user(user).write({'attachment_ids': [(5, 0, 0)]})
        for user in (self.u_user, self.u_mgr, self.u_admin):
            with self.assertRaises(AccessError, msg=user.name):
                att.with_user(user).unlink()
            with self.assertRaises(AccessError, msg=user.name):
                att.with_user(user).write({'datas': 'Ynllcg=='})
        with self.assertRaises(AccessError):
            att.sudo().unlink()
        self.assertIn(att, log.attachment_ids)

    def test_manager_can_add_a_file_and_it_is_recorded(self):
        log = self._log()
        # make the entry old enough for the history to show its changes
        self.env.cr.execute("UPDATE simply_fleet_fuel_log SET create_date = create_date - interval '5 minutes' WHERE id = %s", (log.id,))
        log.invalidate_recordset()
        att = self.file_model.create({'name': 'odo.png', 'datas': 'aGVsbG8=', 'res_model': log._name, 'res_id': log.id})
        log.with_user(self.u_mgr).write({'attachment_ids': [(4, att.id)]})
        history = log.sf_change_history(log.id)
        labels = [c['label'] for e in history['entries'] for c in e['changes']]
        self.assertIn('Attachment added', labels)

    def test_unlinked_upload_can_still_be_discarded(self):
        """The upload queue discards a file the user removed before it was linked to the entry."""
        log = self._log()
        att = self.file_model.with_user(self.u_user).create(
            {'name': 'tmp.png', 'datas': 'aGVsbG8=', 'res_model': log._name, 'res_id': log.id})
        att.with_user(self.u_user).unlink()
        self.assertFalse(att.exists())

    # --- history is permanent -----------------------------------------
    def test_history_cannot_be_deleted_or_edited(self):
        log = self._log()
        log.with_user(self.u_mgr).write({'notes': 'first'})
        self.env.cr.precommit.run()
        msgs = self.env['mail.message'].search([('model', '=', log._name), ('res_id', '=', log.id)])
        self.assertTrue(msgs)
        with self.assertRaises(AccessError):
            msgs.with_user(self.u_admin).unlink()
        with self.assertRaises(AccessError):
            msgs.with_user(self.u_mgr).write({'body': 'rewritten'})

    def test_audit_records_cannot_be_changed_or_deleted(self):
        rec = self.env['simply.fleet.fuel.log.audit'].create({'event': 'entry_deleted', 'detail': 'x'})
        with self.assertRaises(AccessError):
            rec.with_user(self.u_admin).unlink()
        with self.assertRaises(AccessError):
            rec.with_user(self.u_admin).write({'detail': 'y'})
