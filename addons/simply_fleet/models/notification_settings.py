from odoo import models, fields, api


class SimplyFleetNotificationSettings(models.Model):
    _name = 'simply.fleet.notification.settings'
    _description = 'Notification Settings'

    reminder_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_reminder_rel', 'settings_id', 'user_id',
        string='Reminder Notifications')
    inspection_schedule_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_insp_sched_rel', 'settings_id', 'user_id',
        string='Inspection Schedule Notifications')
    issue_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_issue_rel', 'settings_id', 'user_id',
        string='Issue Notifications')
    work_order_created_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_wo_created_rel', 'settings_id', 'user_id',
        string='Work Order Created Notifications')
    work_order_closed_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_wo_closed_rel', 'settings_id', 'user_id',
        string='Work Order Closed Notifications')
    trip_schedule_user_ids = fields.Many2many(
        'res.users', 'sf_notif_settings_trip_rel', 'settings_id', 'user_id',
        string='Trip Schedule Notifications')

    @api.model
    def get_settings_id(self):
        rec = self.search([], limit=1)
        if not rec:
            rec = self.create({})
        return rec.id
