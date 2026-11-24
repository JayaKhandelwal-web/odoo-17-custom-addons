from odoo import models, fields


class TransportersDriver(models.Model):
    _name = 'transporters.driver'
    _inherit = ['mail.thread']
    _description = 'Transport Driver'
    _order = 'name'

    name = fields.Char(string='Driver Name', required=True)
    phone = fields.Char(string='Phone')
    license_number = fields.Char(string='License No.')
    email = fields.Char(string='Email')
    website = fields.Char(string='Website')
    facebook = fields.Char(string='Facebook')
    skype = fields.Char(string='Skype')
    category = fields.Char(string='Category')
    staff_id = fields.Many2one('res.users', string='Assigned Staff Member')
    vehicle_ids = fields.Many2many('transporters.vehicle.type', string='Vehicle Types')
    base_location = fields.Char(string='Base Location')
    internal_note = fields.Text(string='Internal Note')
    bank_details = fields.Text(string='Bank Details')
    photo = fields.Binary(string='Photo', attachment=True)
    working_days = fields.Char(string='Working Days')
    can_bid = fields.Boolean(string='Can see and bid for available jobs')
    gps_tracking = fields.Selection([
        ('default', 'Use the company setting'),
        ('on', 'Always on for this driver'),
        ('off', 'Always off for this driver'),
    ], string='Driver App GPS Tracking', default='default')
    disable_triggered_emails = fields.Boolean(string='Disable triggered emails')
    portal_password_hash = fields.Char(string='Portal Password Hash', copy=False)

    def set_portal_password(self, password):
        crypt = self.env['res.users']._crypt_context()
        for rec in self:
            rec.portal_password_hash = crypt.hash(password)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one('res.company', default=lambda self: self.env.company)
