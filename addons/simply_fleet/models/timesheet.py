from odoo import models, fields, api


class SimplyFleetDailyTimesheet(models.Model):
    _name = 'simply.fleet.daily.timesheet'
    _description = 'Daily Timesheet'
    _order = 'date desc, time desc, id desc'

    name = fields.Char(string='Reference', readonly=True, copy=False, default='New')
    vehicle_id = fields.Many2one('simply.fleet.vehicle', string='Asset', required=True)
    employee_id = fields.Many2one('hr.employee', string='Driver/Operator', required=True)
    date = fields.Date(string='Date', required=True, default=fields.Date.context_today)
    time = fields.Char(string='Time', help='24-hour HH:MM')
    attachment_ids = fields.Many2many('ir.attachment', string='Attachments')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('simply.fleet.daily.timesheet') or 'New'
        return super().create(vals_list)
