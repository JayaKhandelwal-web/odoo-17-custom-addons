from odoo import models, fields, api


class TranzactNetworkTag(models.Model):
    _name = 'tranzact.network.tag'
    _description = 'TranZact Network Tag'
    _order = 'name'

    name = fields.Char(required=True)


class TranzactNetworkAddress(models.Model):
    _name = 'tranzact.network.address'
    _description = 'TranZact Network Address'
    _order = 'id'

    company_id = fields.Many2one('tranzact.network.company', required=True, ondelete='cascade')
    address_type = fields.Selection([('billing', 'Billing'), ('delivery', 'Delivery')], required=True)
    label = fields.Char(string='Address Name')
    gst_number = fields.Char(string='GST Number')
    line1 = fields.Char(string='Address Line 1')
    line2 = fields.Char(string='Address Line 2')
    city = fields.Char()
    state_name = fields.Char(string='State')
    pincode = fields.Char()
    country_name = fields.Char(string='Country', default='India')
    gst_type = fields.Char(string='GST Type', default='Regular')


class TranzactNetworkContact(models.Model):
    _name = 'tranzact.network.contact'
    _description = 'TranZact Network Contact'
    _order = 'id'

    company_id = fields.Many2one('tranzact.network.company', required=True, ondelete='cascade')
    name = fields.Char(required=True)
    last_name = fields.Char()
    email = fields.Char()
    phone = fields.Char()


class TranzactNetworkCompany(models.Model):
    _name = 'tranzact.network.company'
    _description = 'TranZact Buyer / Supplier'
    _order = 'added_on desc, id desc'

    name = fields.Char(string='Company Name', required=True)
    category = fields.Selection([
        ('Buyer', 'Buyer'),
        ('Supplier', 'Supplier'),
        ('Both', 'Both'),
    ], string='Category', default='Both', required=True)
    city = fields.Char()
    contact_number = fields.Char(string='Contact Number')
    tag_ids = fields.Many2many('tranzact.network.tag', string='Tags')
    added_on = fields.Date(string='Added On', default=fields.Date.today)
    active = fields.Boolean(default=True)

    email = fields.Char(string='Company Email')
    gst_number = fields.Char(string='GST Number')
    gst_type = fields.Selection([
        ('Regular', 'Regular'),
        ('Composition', 'Composition'),
        ('Unregistered', 'Unregistered'),
        ('Consumer', 'Consumer'),
    ], string='GST Type', default='Regular')
    address_line_1 = fields.Char(string='Address Line 1')
    address_line_2 = fields.Char(string='Address Line 2')
    pincode = fields.Char()
    state_name = fields.Char(string='State')
    country_name = fields.Char(string='Country', default='India')
    company_reference_code = fields.Char(string='Company Reference Code')

    contact_person_name = fields.Char(string='Contact Person Name')
    contact_person_email = fields.Char(string='Contact Person Email')
    contact_person_phone = fields.Char(string='Contact Person Phone')

    reference = fields.Char(string='Reference')
    tcs = fields.Selection([
        ('none', 'None'), ('0.1', '0.1%'), ('1', '1%'),
    ], string='TCS', default='none')
    opening_balance_payable = fields.Float(string='Net Payables', default=0.0)
    opening_balance_receivable = fields.Float(string='Net Receivables', default=0.0)

    billing_address_ids = fields.One2many('tranzact.network.address', 'company_id',
                                          domain=[('address_type', '=', 'billing')])
    delivery_location_ids = fields.One2many('tranzact.network.address', 'company_id',
                                            domain=[('address_type', '=', 'delivery')])
    additional_contact_ids = fields.One2many('tranzact.network.contact', 'company_id')
