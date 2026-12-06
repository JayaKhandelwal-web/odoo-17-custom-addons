from odoo import models, fields, api, _
from odoo.exceptions import AccessError

FUEL_LOG = 'simply.fleet.fuel.log'

# FOR NOW NOBODY CAN DELETE A FUEL LOG ENTRY OR ITS FILES, Administrators included.
# To let Administrators delete again, set this to True (and the Administrator row of the
# fuel log in security/ir.model.access.csv back to unlink=1, and FUEL_LOG_DELETE_ENABLED in
# sf_fillup_shell.js / sf_fillup_form.js to true).
ALLOW_ADMIN_FUEL_LOG_DELETE = False
HISTORY_SUBJECTS = ('Attachment added', 'Attachment removed')


class SimplyFleetFuelLogAudit(models.Model):
    """Permanent record of the things that cannot be seen on a fill-up any more once they happen:
    an entry deleted by an Administrator, a file taken off an entry. Records here can be read by
    managers but never changed or deleted by anybody."""
    _name = 'simply.fleet.fuel.log.audit'
    _description = 'Fuel Log Audit Record'
    _order = 'id desc'

    event = fields.Selection([
        ('entry_deleted', 'Entry deleted'),
        ('attachment_deleted', 'Attachment deleted'),
    ], string='What happened', required=True, readonly=True)
    res_id = fields.Integer(string='Entry ID', readonly=True)
    vehicle_name = fields.Char(string='Vehicle', readonly=True)
    entry_datetime = fields.Datetime(string='Entry date', readonly=True)
    detail = fields.Text(string='Details', readonly=True)
    history_snapshot = fields.Text(string='Change history at that time', readonly=True)
    user_id = fields.Many2one('res.users', string='Done by', readonly=True,
                              default=lambda self: self.env.user)

    def write(self, vals):
        if not self.env.su:
            raise AccessError(_("Audit records cannot be changed."))
        return super().write(vals)

    def unlink(self):
        if not self.env.context.get('module_uninstall'):
            raise AccessError(_("Audit records cannot be deleted."))
        return super().unlink()


class MailMessageFuelLogGuard(models.Model):
    """The history of a fill-up (who changed what) is permanent: it cannot be edited or deleted.
    The only exception is the entry itself being deleted by an Administrator, which keeps a copy
    in the audit record first."""
    _inherit = 'mail.message'

    def _sf_is_fuel_log_history(self):
        return any(m.model == FUEL_LOG for m in self.sudo())

    def unlink(self):
        if (not self.env.context.get('sf_fuel_log_cascade')
                and not self.env.context.get('module_uninstall')
                and self._sf_is_fuel_log_history()):
            raise AccessError(_("The history of a fuel log entry cannot be deleted."))
        return super().unlink()

    def write(self, vals):
        if (not self.env.su and {'body', 'subject', 'tracking_value_ids', 'res_id', 'model'} & set(vals)
                and self._sf_is_fuel_log_history()):
            raise AccessError(_("The history of a fuel log entry cannot be changed."))
        return super().write(vals)


class IrAttachmentFuelLogGuard(models.Model):
    """Files on a fill-up (odometer photo, bill) cannot be deleted or swapped except by an
    Administrator, who leaves a permanent audit record."""
    _inherit = 'ir.attachment'

    def _sf_fuel_log_files(self):
        """The files in this set that are attached to a fill-up. A file that was uploaded but not
        yet linked to its fill-up (the upload queue discarding one the user just removed) is not
        protected: it never appeared on the entry."""
        cand = self.filtered(lambda a: a.res_model == FUEL_LOG and a.res_id)
        if not cand:
            return cand
        self.env.cr.execute(
            "SELECT attachment_id FROM fleet_fuel_log_attachment_rel WHERE attachment_id IN %s",
            (tuple(cand.ids),))
        linked = {r[0] for r in self.env.cr.fetchall()}
        return cand.filtered(lambda a: a.id in linked)

    def _sf_can_manage_fuel_files(self):
        if self.env.context.get('module_uninstall') or not ALLOW_ADMIN_FUEL_LOG_DELETE:
            return bool(self.env.context.get('module_uninstall'))
        return self.env.su or self.env.user.has_group('base.group_system')

    def unlink(self):
        files = self.sudo()._sf_fuel_log_files()
        if files:
            if not self._sf_can_manage_fuel_files():
                raise AccessError(_("Files attached to a fuel log entry cannot be deleted at the moment."))
            # A file removed because its entry is being deleted is covered by that deletion's record.
            if not self.env.context.get('sf_fuel_log_cascade'):
                for f in files:
                    self.env['simply.fleet.fuel.log.audit'].sudo().create({
                        'event': 'attachment_deleted',
                        'res_id': f.res_id,
                        'detail': _("File deleted: %s", f.name),
                    })
        return super().unlink()

    def write(self, vals):
        if {'datas', 'raw', 'db_datas', 'res_id', 'res_model', 'store_fname'} & set(vals):
            if self.sudo()._sf_fuel_log_files() and not self._sf_can_manage_fuel_files():
                raise AccessError(_("Files attached to a fuel log entry cannot be replaced at the moment."))
        return super().write(vals)
