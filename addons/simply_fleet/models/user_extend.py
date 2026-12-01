from odoo import models, fields, api, _


class ResUsersInherit(models.Model):
    _inherit = 'res.users'

    joining_date = fields.Date(string='Joining Date')
    address = fields.Char(string='Address')
    comments = fields.Text(string='Comments')


class UserDocument(models.Model):
    _name = 'simply.fleet.user.document'
    _description = 'User Document'
    _order = 'id desc'

    user_id = fields.Many2one('res.users', string='User', required=True, ondelete='cascade')
    document_name = fields.Char(string='Document Name', required=True)
    document_file = fields.Binary(string='File')
    file_name = fields.Char(string='File Name')
    license_number = fields.Char(string='License #')
    expiry = fields.Date(string='Expiry')
    address = fields.Char(string='Address')
    available_to_driver = fields.Boolean(string='Available to Driver/Operator', default=True)
    custom_details = fields.Text(string='Extra Details', help='JSON list of {title, value} pairs')
    has_reminder = fields.Boolean(string='Reminder Set')
    reminder_days = fields.Integer(string='Remind Before (Days)')
    renewal_ids = fields.One2many('simply.fleet.user.renewal', 'user_document_id', string='Reminders')

    def sf_sync_reminder(self):
        """Keep this document's expiry reminder in step with its settings: it is
        stored as a User Renewal, so it also shows under Reminders > User
        Renewals. No expiry date or no reminder: the renewal is removed."""
        Renewal = self.env['simply.fleet.user.renewal'].with_context(active_test=False)
        Employee = self.env['hr.employee'].sudo()
        Names = self.env['simply.fleet.document.name'].sudo().with_context(active_test=False)
        for rec in self:
            existing = Renewal.search([('user_document_id', '=', rec.id)], limit=1)
            if not (rec.has_reminder and rec.expiry):
                if existing:
                    existing.sudo().unlink()
                continue
            employee = Employee.search([('user_id', '=', rec.user_id.id)], limit=1)
            if not employee:
                employee = Employee.create({'name': rec.user_id.name, 'user_id': rec.user_id.id})
            name = (rec.document_name or '').strip()
            dname = Names.search([('name', '=ilike', name)], limit=1)
            if not dname:
                dname = Names.create({'name': name})  # a name typed on a user's document
            elif not dname.active:
                dname.active = True
            vals = {
                'employee_id': employee.id,
                'document_name_id': dname.id,
                'user_document_id': rec.id,
                'due_date': rec.expiry,
                'notify_before_days': max(rec.reminder_days or 0, 0),
                'is_recurring': False,
                'active': True,
            }
            if existing:
                existing.write(vals)
            else:
                Renewal.create(vals)
        return True
