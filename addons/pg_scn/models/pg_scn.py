# -*- coding: utf-8 -*-
from odoo import models, fields, api


class PgScn(models.Model):
    _name = 'pg.scn'
    _description = 'P&G Service Completion Note'
    _inherit = ['mail.thread', 'mail.activity.mixin']
    _order = 'id desc'

    name = fields.Char(
        string='SCN Reference', required=True, copy=False,
        readonly=True, default='New', tracking=True
    )
    po_number = fields.Char(string='PO Number', required=True, tracking=True)
    po_date = fields.Date(string='PO Date', required=True)
    description_of_service = fields.Char(string='Description of Service', required=True)
    service_start_date = fields.Date(string='Service Start Date', required=True)
    service_end_date = fields.Date(string='Service End Date', required=True)
    seller_name = fields.Char(string='Seller Name', required=True, tracking=True)
    partner_id = fields.Many2one('res.partner', string='Vendor (Partner)')

    line_ids = fields.One2many('pg.scn.line', 'scn_id', string='Service Lines')

    gst_rate = fields.Float(string='GST Rate (%)', default=18.0)
    subtotal = fields.Float(string='Subtotal', compute='_compute_totals', store=True)
    gst_amount = fields.Float(string='GST Amount', compute='_compute_totals', store=True)
    round_off = fields.Float(string='Round Off', compute='_compute_totals', store=True)
    total_service_value = fields.Float(
        string='Total Service Value (Approved for Payment)',
        compute='_compute_totals', store=True
    )

    # Checklist
    check_po_date = fields.Boolean(
        string='Check PO date and Invoice date. It is not POAI case.')
    check_period = fields.Boolean(
        string='Check period of service. No Service taken without a valid PO and Invoice is After PO date.')
    check_proofs = fields.Boolean(
        string='I have attached all the necessary proofs as per POP standard.')

    # Vendor sign-off
    vendor_name = fields.Char(string='Vendor Name')
    vendor_signature_date = fields.Date(string='Vendor Date')

    # P&G sign-off
    pg_username = fields.Char(string='Username')
    pg_t_number = fields.Char(string='T. Number')
    pg_signature_date = fields.Date(string='P&G Date')

    state = fields.Selection([
        ('draft', 'Draft'),
        ('submitted', 'Submitted'),
        ('approved', 'Approved'),
        ('cancelled', 'Cancelled'),
    ], string='Status', default='draft', tracking=True)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get('name', 'New') == 'New':
                vals['name'] = self.env['ir.sequence'].next_by_code('pg.scn') or 'New'
        return super().create(vals_list)

    @api.depends('line_ids.total_cost', 'gst_rate')
    def _compute_totals(self):
        for rec in self:
            subtotal = sum(rec.line_ids.mapped('total_cost'))
            gst = round(subtotal * rec.gst_rate / 100, 2)
            raw_total = subtotal + gst
            rounded = round(raw_total)
            rec.subtotal = subtotal
            rec.gst_amount = gst
            rec.round_off = rounded - raw_total
            rec.total_service_value = rounded

    def action_submit(self):
        self.write({'state': 'submitted'})

    def action_approve(self):
        self.write({'state': 'approved'})

    def action_cancel(self):
        self.write({'state': 'cancelled'})

    def action_reset_draft(self):
        self.write({'state': 'draft'})

    def action_print_scn(self):
        return self.env.ref('pg_scn.action_report_pg_scn').report_action(self)


class PgScnLine(models.Model):
    _name = 'pg.scn.line'
    _description = 'P&G SCN Line Item'

    scn_id = fields.Many2one('pg.scn', string='SCN', ondelete='cascade')
    sequence = fields.Integer(string='#', default=10)
    service_description = fields.Char(string='Service Description', required=True)
    unit_price = fields.Float(string='Unit Price', digits=(16, 2))
    qty = fields.Float(string='Qty', default=1.0)
    total_cost = fields.Float(
        string='Total Cost / Line Item',
        compute='_compute_total', store=True
    )

    @api.depends('unit_price', 'qty')
    def _compute_total(self):
        for line in self:
            line.total_cost = line.unit_price * line.qty
