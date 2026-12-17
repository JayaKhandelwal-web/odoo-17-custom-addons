import logging

from markupsafe import Markup

from odoo import models, fields, api, _

_logger = logging.getLogger(__name__)


class SimplyFleetVehicleRenewal(models.Model):
    _name = 'simply.fleet.vehicle.renewal'
    _description = 'Vehicle Renewal'
    _order = 'due_date'

    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Asset', required=True)
    task_id = fields.Many2one('simply.fleet.expense.task', string='Expense Task', required=True)
    document_id = fields.Many2one(
        'simply.fleet.document', string='Document', copy=False, index=True, ondelete='cascade',
        help='Set when this renewal is the expiry reminder of a vehicle document.')
    is_recurring = fields.Boolean(string='Recurring', default=True)
    recurring_interval_days = fields.Integer(string='Recurring Interval (Days)')
    recurring_interval_odometer = fields.Float(string='Recurring Interval (Odo)')
    due_date = fields.Date(string='Due On Date')
    due_odometer = fields.Float(string='Due On Odo')
    last_expense_date = fields.Date(string='Last Expense Date')
    last_expense_odometer = fields.Float(string='Last Expense Odo')
    active = fields.Boolean(default=True)
    notify_before_days = fields.Integer(string='Notify Before (Days)')
    notify_before_odometer = fields.Float(string='Notify Before (Odo)')
    notify_user_ids = fields.Many2many(
        'res.users', 'sf_vehicle_renewal_notify_user_rel', 'renewal_id', 'user_id',
        string='Send Notification To')
    notify_email_note = fields.Text(string='Notification Email Instructions')
    notify_last_date = fields.Date(
        string='Last Reminder Sent On', copy=False,
        help='Document reminders repeat daily; this is the day the last one went out.')
    file_updates_seen = fields.Integer(
        string='Document Updates Seen', copy=False,
        help='Number of times the document file had been replaced when this reminder was last set.')
    notify_last_key = fields.Char(
        string='Last Notified For', copy=False,
        help='Due date/odometer a notification was last sent for, so each renewal '
             'is notified once until its due date or odometer changes.')

    auto_create_expense = fields.Boolean(string='Automatically create expense on renewal date')
    expense_vendor = fields.Char(string='Vendor')
    expense_cost = fields.Float(string='Cost')
    expense_transaction_type_id = fields.Many2one('simply.fleet.transaction.type', string='Transaction Type')
    expense_card_number = fields.Char(string='Card Number')
    expense_comments = fields.Text(string='Comments')

    is_overdue = fields.Boolean(string='Overdue', compute='_compute_status', store=False)
    status_days = fields.Integer(string='Status Days', compute='_compute_status', store=False)

    @api.depends('due_date')
    def _compute_status(self):
        today = fields.Date.today()
        for rec in self:
            if rec.due_date:
                delta = (today - rec.due_date).days
                rec.is_overdue = delta > 0
                rec.status_days = abs(delta)
            else:
                rec.is_overdue = False
                rec.status_days = 0

    # ── Notifications ─────────────────────────────────────────────────────
    _SF_NOTIFY_FIELDS = ('notify_before_days', 'notify_before_odometer', 'notify_user_ids',
                         'due_date', 'due_odometer')

    def write(self, vals):
        # Changing when/whom to notify (or the due target) re-arms the reminder.
        if any(f in vals for f in self._SF_NOTIFY_FIELDS) and 'notify_last_key' not in vals:
            vals = dict(vals, notify_last_key=False, notify_last_date=False)
        return super().write(vals)

    def _sf_notify_key(self):
        self.ensure_one()
        return '%s|%s' % (self.due_date or '', self.due_odometer or '')

    def _sf_notification_reasons(self):
        """Why this renewal needs a reminder right now (empty list = not yet).

        Uses the same "whichever comes first" rule as the renewal itself: the
        reminder goes out when the date is within `notify_before_days` of the
        due date, or the odometer is within `notify_before_odometer` km of the
        due reading. Overdue renewals keep qualifying."""
        self.ensure_one()
        reasons = []
        today = fields.Date.context_today(self)
        # A document's reminder always counts the expiry date (even with no
        # "notify before" days): it starts at the latest on the expiry day.
        if self.due_date and (self.notify_before_days or self.document_id):
            left = (self.due_date - today).days
            if left <= (self.notify_before_days or 0):
                if left > 0:
                    reasons.append(_('due on %(d)s (in %(n)s day(s))', d=self.due_date, n=left))
                elif left == 0:
                    reasons.append(_('due today (%s)', self.due_date))
                else:
                    reasons.append(_('overdue since %(d)s (%(n)s day(s) ago)', d=self.due_date, n=-left))
        if self.due_odometer and self.notify_before_odometer:
            left_km = self.due_odometer - (self.vehicle_id.current_odometer or 0.0)
            if left_km <= self.notify_before_odometer:
                if left_km > 0:
                    reasons.append(_('due at %(o)s km (%(k)s km to go)', o=self.due_odometer, k=round(left_km, 1)))
                else:
                    reasons.append(_('due at %(o)s km (passed by %(k)s km)', o=self.due_odometer, k=round(-left_km, 1)))
        return reasons

    def _sf_send_notification(self, reasons):
        """Send the reminder to the chosen users: it lands in their Odoo inbox
        and, depending on each user's notification setting, by email too."""
        self.ensure_one()
        partners = self.notify_user_ids.mapped('partner_id')
        if not partners:
            return False
        subject = _('Renewal reminder: %(task)s for %(veh)s', task=self.task_id.name, veh=self.vehicle_id.name)
        task, veh = self.task_id.name, self.vehicle_id.name
        if len(reasons) == 1:
            body = Markup('<p>%s for <b>%s</b> is %s.</p>') % (task, veh, reasons[0])
        else:
            items = Markup('').join(Markup('<li>%s</li>') % r for r in reasons)
            body = Markup('<p>%s for <b>%s</b>:</p><ul>%s</ul>') % (task, veh, items)
        if self.document_id:
            body += Markup('<p><i>This reminder is sent every day until a new valid document is uploaded.</i></p>')
        agent = self.document_id.agent_name
        phone = self.document_id.agent_phone
        if agent or phone:
            who = ' - '.join(x for x in (agent, phone) if x)
            body += Markup('<p>Contact for this document: <b>%s</b></p>') % who
        if self.notify_email_note:
            body += Markup('<p>%s</p>') % self.notify_email_note
        self.vehicle_id.message_notify(
            partner_ids=partners.ids,
            subject=subject,
            body=body,
            email_layout_xmlid='mail.mail_notification_light',
        )
        return True

    @api.model
    def _cron_send_renewal_notifications(self):
        """Daily job: remind recipients of renewals that are close to (or past)
        their due date / odometer.

        * Document reminders go out EVERY day until a new valid document is
          uploaded (its expiry date then moves past the reminder window).
        * Other renewals are notified once per due target."""
        renewals = self.search([
            ('active', '=', True),
            ('vehicle_id.active', '=', True),  # nothing is sent for an inactive vehicle
            ('notify_user_ids', '!=', False),
            '|', '|', ('notify_before_days', '>', 0), ('notify_before_odometer', '>', 0),
            ('document_id', '!=', False),
        ])
        today = fields.Date.context_today(self)
        sent = 0
        for rec in renewals:
            key = rec._sf_notify_key()
            if rec.document_id:
                if rec.notify_last_date == today:
                    continue  # already reminded today
            elif rec.notify_last_key == key:
                continue
            reasons = rec._sf_notification_reasons()
            if not reasons:
                continue
            try:
                with self.env.cr.savepoint():
                    if rec._sf_send_notification(reasons):
                        rec.with_context(tracking_disable=True).sudo().write(
                            {'notify_last_date': today} if rec.document_id else {'notify_last_key': key})
                        sent += 1
            except Exception:
                _logger.exception('Could not send renewal notification for renewal %s', rec.id)
        return sent
